/**
 * 本机 Claude Code 模式（freebie-radar-plus 新增）。
 *
 * 设置了 PLUS_AI_BRIDGE_URL 后，全部 AI 请求改走宿主机上的桥接程序（bridge/claude-bridge.mjs），
 * 由它调用本机已登录的 Claude Code。此时：
 *   - 不再使用任何模型服务商的 API Key：库里存着的旧密钥启动时清掉，之后也不再保存；
 *   - 端点、模型、协议由环境变量决定，网页里改不了（避免误填回带密钥的外部地址）；
 *   - 每次调用要起一个 claude 进程，比直连接口慢得多，所以放宽超时、压低并发。
 */
import type { AiSettings } from "./ai-settings.ts";

export type LocalAiBridge = { baseUrl: string; token: string; model: string };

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
  return { baseUrl, token: (env.PLUS_AI_BRIDGE_TOKEN ?? "").trim(), model: (env.PLUS_AI_BRIDGE_MODEL ?? "").trim() || "haiku" };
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
    model: bridge.model,
    profile: undefined,
    reasoningLevel: "",
    timeoutSec: LOCAL_AI_TIMEOUT_SEC,
    concurrency: Math.min(s.concurrency, LOCAL_AI_MAX_CONCURRENCY),
  };
}
