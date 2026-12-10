/**
 * 本机定时任务审核（freebie-radar-plus 新增）：站点不主动调用任何 AI。
 *
 * 做法参考 septem.me 的「本机深度分析」：本机定时启动一个 Claude 会话（Claude 桌面应用的 Scheduled 任务，
 * 用的是应用自己的登录），会话通过 scripts/review-local.mjs 从这里取一批待审条目、判定后写回。
 * 站点不需要 API Key，也不连本机；电脑没开时什么都不会坏，下次运行接着处理积压。
 *
 *   GET  /api/plus/review/pending?limit=40   待审条目 + 判定标准
 *   POST /api/plus/review/save               { verdicts: [...], model }
 *
 * 两个接口只认 PLUS_REVIEW_TOKEN（或管理员身份）。这个口令只能做这两件事，拿不到管理权限。
 */
import { createHash, timingSafeEqual } from "node:crypto";
import type { Context, Hono } from "hono";
import { identityOf } from "./auth.ts";
import { all, get, run } from "./db.ts";
import { applyExternalVerdict } from "./enrich/ai-queue.ts";
import { buildSystemPrompt, getAiSettings, type AiVerdict } from "./enrich/ai-settings.ts";
import { LOCAL_REVIEW_LAST_KEY, localAiMode, localReviewModel, localReviewStatus, localReviewToken, localReviewWindowHours, setLocalAiMode, setLocalReviewModel } from "./enrich/local-ai.ts";
import { CONTENT_KIND_KEYS, OBTAIN_KEYS, isCategory, isContentKind, isObtainMode } from "../shared/taxonomy.ts";

const MAX_LIMIT = 60;
const MAX_VERDICTS = 100;

function sameToken(given: string, expected: string): boolean {
  return timingSafeEqual(createHash("sha256").update(given).digest(), createHash("sha256").update(expected).digest());
}

function allowed(c: Context): boolean {
  if (identityOf(c).isAdmin) return true;
  const token = localReviewToken();
  const header = c.req.header("authorization") ?? "";
  return Boolean(token) && header.startsWith("Bearer ") && sameToken(header.slice(7).trim(), token!);
}

type PendingRow = { id: number; title: string; summary: string | null; source_id: string; category: string | null; kind: string | null; price: number | null };

/** 待审：窗口内入库、还没审过、没被屏蔽的有效条目。消费类和福利排前面，其次按分数。 */
export function pendingForReview(limit: number, now = new Date()): { remaining: number; items: PendingRow[] } {
  const since = new Date(now.getTime() - localReviewWindowHours() * 3_600_000).toISOString();
  const where = `status = 'active' AND deleted_at IS NULL AND ai_reviewed_at IS NULL AND first_seen_at >= ?
    AND id NOT IN (SELECT item_id FROM blocked_items)`;
  const remaining = get<{ n: number }>(`SELECT COUNT(*) AS n FROM items WHERE ${where}`, since)?.n ?? 0;
  const items = all<PendingRow>(
    `SELECT id, title, summary, source_id, category, kind, price FROM items WHERE ${where}
     ORDER BY (category IN ('goods','coupon','takeout','cashback') OR kind = 'freebie') DESC, score DESC, id DESC
     LIMIT ?`,
    since, limit,
  );
  return { remaining, items };
}

type SaveResult = { saved: number; rejected: number; skipped: { id: unknown; reason: string }[] };

/** 写回判定。逐条校验；只改「还没审过」的条目，所以拿到口令的人也没法大面积改写已有结论。 */
export function saveReviewVerdicts(input: unknown): SaveResult | { error: string } {
  const body = input && typeof input === "object" && !Array.isArray(input) ? (input as Record<string, unknown>) : null;
  if (!body || !Array.isArray(body.verdicts)) return { error: "请求体要有 verdicts 数组" };
  if (body.verdicts.length > MAX_VERDICTS) return { error: `一次最多写回 ${MAX_VERDICTS} 条` };
  const model = typeof body.model === "string" ? body.model.trim().slice(0, 60) : "";
  const result: SaveResult = { saved: 0, rejected: 0, skipped: [] };
  const seen = new Set<number>();
  for (const raw of body.verdicts) {
    const v = (raw ?? {}) as Record<string, unknown>;
    const id = v.id;
    const skip = (reason: string) => { result.skipped.push({ id, reason }); };
    if (typeof id !== "number" || !Number.isSafeInteger(id) || id < 1) { skip("id 无效"); continue; }
    if (seen.has(id)) { skip("重复"); continue; }
    seen.add(id);
    // 不信任类型：字符串 "false" 会被当成通过
    if (typeof v.keep !== "boolean") { skip("keep 必须是 true / false"); continue; }
    if (!isContentKind(v.kind)) { skip(`kind 只能是 ${CONTENT_KIND_KEYS.join(" / ")}`); continue; }
    if (!isCategory(v.category)) { skip("category 不在分类表里"); continue; }
    if (v.obtain !== undefined && v.obtain !== null && !isObtainMode(v.obtain)) { skip(`obtain 只能是 ${OBTAIN_KEYS.join(" / ")}`); continue; }
    const row = get<{ ai_reviewed_at: string | null }>("SELECT ai_reviewed_at FROM items WHERE id = ? AND deleted_at IS NULL", id);
    if (!row) { skip("条目不存在"); continue; }
    if (row.ai_reviewed_at) { skip("已经审过"); continue; }
    const verdict = {
      index: 0,
      keep: v.keep,
      kind: v.kind,
      category: v.category,
      reason: typeof v.reason === "string" ? v.reason.replace(/\s+/g, " ").trim().slice(0, 60) : "",
      ...(isObtainMode(v.obtain) ? { obtain: v.obtain } : {}),
      ...(typeof v.quality === "number" && Number.isFinite(v.quality) ? { quality: v.quality } : {}),
      ...(Array.isArray(v.tags) ? { tags: v.tags.filter((x): x is string => typeof x === "string").slice(0, 6) } : {}),
      // 留痕：这条结论来自本机的定时任务，以及它自报的模型
      reviewer: "local-claude",
      ...(model ? { model } : {}),
    } as AiVerdict;
    const applied = applyExternalVerdict(id, verdict);
    if (!applied) { skip("写入失败"); continue; }
    result.saved += 1;
    if (!applied.aiKeep) result.rejected += 1;
  }
  if (result.saved) {
    run(
      "INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
      LOCAL_REVIEW_LAST_KEY,
      JSON.stringify({ at: new Date().toISOString(), saved: result.saved, rejected: result.rejected, model }),
      new Date().toISOString(),
    );
  }
  return result;
}

export function registerPlusReview(app: Hono): void {
  /** 会话开工前先问一句：现在有没有活、站长要用哪个模型判 */
  app.get("/api/plus/review/status", (c) => {
    if (!allowed(c)) return c.json({ error: "需要审核口令（PLUS_REVIEW_TOKEN）" }, 401);
    const active = localAiMode() === "pull";
    const status = localReviewStatus();
    return c.json({ active, model: active ? localReviewModel() : "", pending: active ? status.pending : 0, windowHours: status.windowHours });
  });

  /** 切换定时任务方式下判定用的模型（仅管理员） */
  app.put("/api/plus/ai-review-model", async (c) => {
    if (!identityOf(c).isAdmin) return c.json({ error: "需要管理权限" }, 403);
    const body = (await c.req.json().catch(() => null)) as { model?: unknown } | null;
    const result = setLocalReviewModel(body?.model);
    if (!result.ok) return c.json({ error: result.error }, 400);
    return c.json({ model: result.model });
  });

  app.get("/api/plus/review/pending", (c) => {
    if (!allowed(c)) return c.json({ error: "需要审核口令（PLUS_REVIEW_TOKEN）" }, 401);
    // 网页上切到了「命令行」方式：新条目由站点自己实时审，定时任务这次没有活，直接收工
    if (localAiMode() !== "pull") {
      return c.json({ remaining: 0, criteria: "", items: [], note: "站点当前没有使用定时任务方式审核，这次不需要做任何事" });
    }
    const limit = Math.min(Math.max(Math.floor(Number(c.req.query("limit") ?? 40)) || 40, 1), MAX_LIMIT);
    const { remaining, items } = pendingForReview(limit);
    return c.json({
      remaining,
      model: localReviewModel(),
      // 判定标准和站点自己调 AI 时用的是同一份（含站长在「AI 引擎」里写的补充规则）
      criteria: buildSystemPrompt(getAiSettings()),
      items: items.map((it) => ({
        id: it.id,
        title: it.title.slice(0, 200),
        summary: (it.summary ?? "").replace(/\s+/g, " ").trim().slice(0, 240),
        source: it.source_id,
        guess: { category: it.category, kind: it.kind, price: it.price },
      })),
    });
  });

  app.post("/api/plus/review/save", async (c) => {
    if (!allowed(c)) return c.json({ error: "需要审核口令（PLUS_REVIEW_TOKEN）" }, 401);
    const result = saveReviewVerdicts(await c.req.json().catch(() => null));
    if ("error" in result) return c.json(result, 400);
    return c.json({ ...result, remaining: localReviewStatus().pending });
  });

  /** 切换本机 AI 的方式（仅管理员；审核口令不能切） */
  app.put("/api/plus/ai-mode", async (c) => {
    if (!identityOf(c).isAdmin) return c.json({ error: "需要管理权限" }, 403);
    const body = (await c.req.json().catch(() => null)) as { mode?: unknown } | null;
    const result = setLocalAiMode(body?.mode);
    if (!result.ok) return c.json({ error: result.error }, 400);
    return c.json({ mode: result.mode });
  });
}
