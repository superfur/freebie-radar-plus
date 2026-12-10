/**
 * 本机 Claude Code 模式（freebie-radar-plus 新增）。
 *
 * 设置了 PLUS_AI_BRIDGE_URL 后，全部 AI 请求改走宿主机上的桥接程序（bridge/claude-bridge.mjs），
 * 由它调用本机已登录的 Claude Code。此时：
 *   - 不再使用任何模型服务商的 API Key：库里存着的旧密钥启动时清掉，之后也不再保存；
 *   - 端点、协议由环境变量决定，网页里改不了（避免误填回带密钥的外部地址）；
 *     模型可以在网页上从 haiku / sonnet / opus 里切换，默认值来自 PLUS_AI_BRIDGE_MODEL；
 *   - 每次调用要起一个 claude 进程，比直连接口慢得多，所以放宽超时、压低并发。
 */
import type { AiSettings } from "./ai-settings.ts";
import { get, run } from "../db.ts";

export type LocalAiBridge = { baseUrl: string; token: string; model: string };

/** 网页上可以切换的模型（Claude Code 的模型别名）。默认 sonnet：判定比 haiku 稳，速度和额度消耗居中 */
export const LOCAL_AI_MODELS = ["haiku", "sonnet", "opus"] as const;
export const LOCAL_AI_DEFAULT_MODEL = "sonnet";

export function isLocalAiModel(value: unknown): value is (typeof LOCAL_AI_MODELS)[number] {
  return typeof value === "string" && (LOCAL_AI_MODELS as readonly string[]).includes(value);
}

export function localAiBridge(env: NodeJS.ProcessEnv = process.env): LocalAiBridge | null {
  const raw = (env.PLUS_AI_BRIDGE_URL ?? "").trim().replace(/\/+$/, "");
  if (!raw) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  // 桥接程序模仿的是 OpenAI 的路径（/v1/chat/completions）：地址没带路径时补上 /v1
  const baseUrl = url.pathname === "/" || url.pathname === "" ? raw + "/v1" : raw;
  return { baseUrl, token: (env.PLUS_AI_BRIDGE_TOKEN ?? "").trim(), model: (env.PLUS_AI_BRIDGE_MODEL ?? "").trim() || LOCAL_AI_DEFAULT_MODEL };
}

/** 一次 claude 调用实测 7~20 秒，批量大时更久 */
export const LOCAL_AI_TIMEOUT_SEC = 150;
export const LOCAL_AI_MAX_CONCURRENCY = 2;

/** 把已保存的设置换成「走本机桥接」的有效设置；其余选项（提示词、批量、来源范围等）保持用户的选择 */
export function applyLocalAi(s: AiSettings, bridge: LocalAiBridge): AiSettings {
  return {
    ...s,
    protocol: "",
    baseUrl: bridge.baseUrl,
    // 这是本机桥接的访问口令，不是服务商密钥；只在内存里，不落库
    apiKey: bridge.token,
    // 网页上选过模型就用选的；没选过用环境变量里的默认值
    model: isLocalAiModel(s.model) ? s.model : bridge.model,
    profile: undefined,
    reasoningLevel: "",
    timeoutSec: LOCAL_AI_TIMEOUT_SEC,
    concurrency: Math.min(s.concurrency, LOCAL_AI_MAX_CONCURRENCY),
  };
}

/* ------------------------------------------------------------------ *
 * 两种本机方式，可在网页「AI 引擎」里切换
 *   bridge  命令行的 Claude Code：站点实时调用宿主机上的桥接程序（PLUS_AI_BRIDGE_URL）
 *   pull    Claude 应用的定时任务：站点不调 AI，应用里的会话定时来取待审条目、写回判定（PLUS_REVIEW_TOKEN）
 * 两种用的是两个不同的登录 / 订阅。同一时刻只有一种生效，避免同一批条目被审两遍。
 * ------------------------------------------------------------------ */

export type LocalAiMode = "bridge" | "pull";

const MODE_KEY = "plus_ai_mode";
export const LOCAL_REVIEW_LAST_KEY = "plus_review_last";

/** 定时任务取审用的口令：只能取待审条目和写回判定，拿不到管理权限 */
export function localReviewToken(env: NodeJS.ProcessEnv = process.env): string | null {
  const token = (env.PLUS_REVIEW_TOKEN ?? "").trim();
  return token.length >= 16 ? token : null;
}

/** 只审最近多少小时入库的条目：更早的线报已经过了时效，不值得花额度 */
export function localReviewWindowHours(env: NodeJS.ProcessEnv = process.env): number {
  const n = Number((env.PLUS_REVIEW_WINDOW_HOURS ?? "").trim());
  return Number.isFinite(n) && n >= 1 && n <= 720 ? n : 48;
}

/** 这台机器上配置好了哪几种方式 */
export function availableLocalAiModes(env: NodeJS.ProcessEnv = process.env): LocalAiMode[] {
  const modes: LocalAiMode[] = [];
  if (localAiBridge(env)) modes.push("bridge");
  if (localReviewToken(env)) modes.push("pull");
  return modes;
}

/** 当前生效的方式：网页上选过且仍然可用就用选的，否则取第一个可用的；都没配置返回 null（回到填端点和密钥的原方式） */
export function localAiMode(env: NodeJS.ProcessEnv = process.env): LocalAiMode | null {
  const modes = availableLocalAiModes(env);
  if (!modes.length) return null;
  let chosen: string | undefined;
  try {
    chosen = get<{ value: string }>("SELECT value FROM settings WHERE key = ?", MODE_KEY)?.value;
  } catch { /* 库还没建好时按默认 */ }
  return modes.find((m) => m === chosen) ?? modes[0]!;
}

export function setLocalAiMode(mode: unknown): { ok: true; mode: LocalAiMode } | { ok: false; error: string } {
  const modes = availableLocalAiModes();
  if (mode !== "bridge" && mode !== "pull") return { ok: false, error: "mode 只能是 bridge 或 pull" };
  if (!modes.includes(mode)) {
    return { ok: false, error: mode === "bridge" ? "还没配置命令行桥接（PLUS_AI_BRIDGE_URL）" : "还没配置定时任务口令（PLUS_REVIEW_TOKEN）" };
  }
  run(
    "INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
    MODE_KEY, mode, new Date().toISOString(),
  );
  return { ok: true, mode };
}

/** 定时任务方式的进度：窗口内还有多少条没审、上一次写回的情况 */
export function localReviewStatus(now = new Date()): { pending: number; windowHours: number; last: { at: string; saved: number; rejected: number; model: string } | null } {
  const windowHours = localReviewWindowHours();
  const since = new Date(now.getTime() - windowHours * 3_600_000).toISOString();
  let pending = 0;
  let last = null;
  try {
    pending = get<{ n: number }>(
      "SELECT COUNT(*) AS n FROM items WHERE status = 'active' AND deleted_at IS NULL AND ai_reviewed_at IS NULL AND first_seen_at >= ? AND id NOT IN (SELECT item_id FROM blocked_items)",
      since,
    )?.n ?? 0;
    const raw = get<{ value: string }>("SELECT value FROM settings WHERE key = ?", LOCAL_REVIEW_LAST_KEY)?.value;
    if (raw) last = JSON.parse(raw) as { at: string; saved: number; rejected: number; model: string };
  } catch { /* 统计失败不影响设置页 */ }
  return { pending, windowHours, last };
}

/* ------------------------------------------------------------------ *
 * 定时任务方式下用哪个模型判定
 * 会话本身的模型是在 Claude 应用里定的，站点管不到；这里选的模型随「取待审」一起下发，
 * 会话把每一批判定交给这个模型的子代理去做。空字符串 = 不指定，会话自己判。
 * ------------------------------------------------------------------ */

const REVIEW_MODEL_KEY = "plus_review_model";
export const LOCAL_REVIEW_MODELS = ["", ...LOCAL_AI_MODELS] as const;

export function localReviewModel(): string {
  try {
    const stored = get<{ value: string }>("SELECT value FROM settings WHERE key = ?", REVIEW_MODEL_KEY)?.value;
    if (stored !== undefined && (LOCAL_REVIEW_MODELS as readonly string[]).includes(stored)) return stored;
  } catch { /* 库还没建好时按默认 */ }
  return LOCAL_AI_DEFAULT_MODEL;
}

export function setLocalReviewModel(model: unknown): { ok: true; model: string } | { ok: false; error: string } {
  if (typeof model !== "string" || !(LOCAL_REVIEW_MODELS as readonly string[]).includes(model)) {
    return { ok: false, error: "model 只能是 haiku / sonnet / opus，或空字符串（跟随定时任务自己的模型）" };
  }
  run(
    "INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
    REVIEW_MODEL_KEY, model, new Date().toISOString(),
  );
  return { ok: true, model };
}
