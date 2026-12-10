// freebie-radar-plus 新增：Claude 应用定时任务方式（取待审 / 写回判定），以及两种本机方式的切换
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";

const REVIEW_TOKEN = "review-token-0123456789abcdef";
let app: Hono;
let closeDb: (() => void) | undefined;
let run: (sql: string, ...params: unknown[]) => unknown;
let get: <T>(sql: string, ...params: unknown[]) => T | undefined;
let settings: typeof import("../src/server/enrich/ai-settings.ts");
let local: typeof import("../src/server/enrich/local-ai.ts");
const ids: Record<string, number> = {};

before(async () => {
  Object.assign(process.env, {
    DATABASE_PATH: ":memory:", SITE_MODE: "selfhost", NODE_ENV: "test", ADMIN_TOKEN: "admin-secret-for-review-test",
    AI_BASE_URL: "", AI_MODEL: "", AI_API_KEY: "", PUSH_CHANNEL: "none", ENABLE_SCHEDULER: "false",
  });
  delete process.env.PLUS_AI_BRIDGE_URL;
  delete process.env.PLUS_REVIEW_TOKEN;
  const db = await import("../src/server/db.ts");
  const { ensureSources, ingestItems } = await import("../src/server/collectors/index.ts");
  const { registerApi } = await import("../src/server/routes.ts");
  const { registerPlusReview } = await import("../src/server/plus-review.ts");
  settings = await import("../src/server/enrich/ai-settings.ts");
  local = await import("../src/server/enrich/local-ai.ts");
  db.migrate();
  ensureSources();
  closeDb = db.closeDb;
  run = db.run as typeof run;
  get = db.get as typeof get;

  // externalId, title, category, kind, hoursAgo, score
  const fixtures: [string, string, string, string, number, number][] = [
    ["r-coupon", "空刻意面6份 56.8元", "coupon", "deal", 2, 50],
    ["r-chat", "今天生日有啥撸", "cashback", "info", 2, 40],
    ["r-news", "某公司发布财报", "finance", "news", 2, 99],
    ["r-old", "三天前的好价 1元", "coupon", "deal", 80, 99],
  ];
  for (const [externalId, title, category, kind, hoursAgo, score] of fixtures) {
    ingestItems("xianbao-push", [{ externalId, title, summary: "说明文字", url: `https://example.com/r/${externalId}` }]);
    const seen = new Date(Date.now() - hoursAgo * 3_600_000).toISOString();
    run("UPDATE items SET category=?,kind=?,score=?,status='active',ai_keep=NULL,ai_reviewed_at=NULL,first_seen_at=? WHERE external_id=?", category, kind, score, seen, externalId);
    ids[externalId] = get<{ id: number }>("SELECT id FROM items WHERE external_id=?", externalId)!.id;
  }
  app = new Hono();
  registerApi(app);
  registerPlusReview(app);
});

after(() => {
  delete process.env.PLUS_AI_BRIDGE_URL;
  delete process.env.PLUS_AI_BRIDGE_TOKEN;
  delete process.env.PLUS_REVIEW_TOKEN;
  closeDb?.();
});

const withToken = (token = REVIEW_TOKEN) => ({ Authorization: "Bearer " + token });
const admin = { Authorization: "Bearer admin-secret-for-review-test", "Content-Type": "application/json" };
const save = (body: unknown, headers: Record<string, string> = withToken()) =>
  app.request("/api/plus/review/save", { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) });

test("没配置口令时接口关闭；配置后只认口令或管理员", async () => {
  assert.equal(local.localAiMode(), null);
  assert.equal((await app.request("/api/plus/review/pending", { headers: withToken() })).status, 401);
  process.env.PLUS_REVIEW_TOKEN = REVIEW_TOKEN;
  assert.equal(local.localAiMode(), "pull");
  assert.equal((await app.request("/api/plus/review/pending")).status, 401);
  assert.equal((await app.request("/api/plus/review/pending", { headers: withToken("wrong-token-0000000000") })).status, 401);
  assert.equal((await save({ verdicts: [] }, {})).status, 401);
  assert.equal((await app.request("/api/plus/review/pending", { headers: withToken() })).status, 200);
  assert.equal((await app.request("/api/plus/review/pending", { headers: admin })).status, 200);
  // 审核口令不是管理口令：管理接口照样进不去
  assert.notEqual((await app.request("/api/ai", { headers: withToken() })).status, 200);
  assert.equal((await app.request("/api/plus/ai-mode", { method: "PUT", headers: { ...withToken(), "Content-Type": "application/json" }, body: JSON.stringify({ mode: "pull" }) })).status >= 400, true);
});

test("定时任务方式下站点自己不调 AI，设置页不显示也不保存密钥", () => {
  const s = settings.getAiSettings();
  assert.equal(s.baseUrl, "");
  assert.equal(s.apiKey, "");
  assert.equal(settings.aiReady(), false);
  const pub = settings.publicAiSettings();
  assert.equal(pub.localClaude, true);
  assert.equal(pub.localMode, "pull");
  assert.deepEqual(pub.localModes, ["pull"]);
  assert.deepEqual(pub.localModels, []);
  assert.equal(pub.localReview?.pending, 3);
  settings.saveAiSettings({ apiKey: "sk-sneaky", baseUrl: "https://evil.example/v1", model: "gpt" });
  const stored = JSON.parse(get<{ value: string }>("SELECT value FROM settings WHERE key='ai'")!.value) as { apiKey: string; baseUrl: string };
  assert.equal(stored.apiKey, "");
  assert.equal(stored.baseUrl, "");
});

test("取待审：只给窗口内没审过的，消费类和福利排前面，带上判定标准", async () => {
  const res = await app.request("/api/plus/review/pending?limit=10", { headers: withToken() });
  const body = await res.json() as { remaining: number; criteria: string; items: { id: number; title: string; source: string }[] };
  assert.equal(body.remaining, 3);
  assert.deepEqual(body.items.map((i) => i.id), [ids["r-coupon"], ids["r-chat"], ids["r-news"]], "消费类优先于分数更高的新闻；80 小时前的不给");
  assert.match(body.criteria, /category/);
  assert.equal(body.items[0]!.source, "xianbao-push");
  const one = await (await app.request("/api/plus/review/pending?limit=1", { headers: withToken() })).json() as { items: unknown[] };
  assert.equal(one.items.length, 1);
});

test("写回：逐条校验，合法的落库，坏的列在 skipped 里；已审过的不能再改", async () => {
  const res = await save({
    model: "claude-test",
    verdicts: [
      { id: ids["r-coupon"], keep: true, kind: "deal", category: "coupon", obtain: "paid", quality: 4, reason: "意面 6 份到手 56.8 元" },
      { id: ids["r-chat"], keep: false, kind: "noise", category: "other", reason: "闲聊，没有可领的东西" },
      { id: ids["r-news"], keep: "true", kind: "news", category: "finance", reason: "字符串 true 不算" },
      { id: ids["r-news"], keep: true, kind: "news", category: "finance", reason: "同一个 id 第二次出现" },
      { id: 99999999, keep: true, kind: "deal", category: "coupon", reason: "不存在" },
      { id: ids["r-old"], keep: true, kind: "banana", category: "coupon", reason: "kind 不合法" },
      { id: "12", keep: true, kind: "deal", category: "coupon", reason: "id 不是数字" },
    ],
  });
  assert.equal(res.status, 200);
  const body = await res.json() as { saved: number; rejected: number; skipped: { id: unknown; reason: string }[]; remaining: number };
  assert.equal(body.saved, 2);
  assert.equal(body.rejected, 1);
  assert.equal(body.skipped.length, 5);
  assert.equal(body.remaining, 1);

  const kept = get<{ ai_keep: number; kind: string; category: string; ai: string; ai_reviewed_at: string | null }>("SELECT ai_keep, kind, category, ai, ai_reviewed_at FROM items WHERE id=?", ids["r-coupon"])!;
  assert.equal(kept.ai_keep, 1);
  assert.equal(kept.category, "coupon");
  assert.ok(kept.ai_reviewed_at);
  const ai = JSON.parse(kept.ai) as { reason: string; reviewer: string; model: string };
  assert.equal(ai.reviewer, "local-claude");
  assert.equal(ai.model, "claude-test");
  assert.equal(get<{ ai_keep: number }>("SELECT ai_keep FROM items WHERE id=?", ids["r-chat"])!.ai_keep, 0);

  // 拿到口令也不能改写已有结论
  const again = await (await save({ verdicts: [{ id: ids["r-chat"], keep: true, kind: "freebie", category: "cashback", reason: "想翻案" }] })).json() as { saved: number; skipped: { reason: string }[] };
  assert.equal(again.saved, 0);
  assert.equal(again.skipped[0]!.reason, "已经审过");
  assert.equal(get<{ ai_keep: number }>("SELECT ai_keep FROM items WHERE id=?", ids["r-chat"])!.ai_keep, 0);

  assert.equal((await save({ verdicts: "x" })).status, 400);
  assert.equal((await save({ verdicts: Array.from({ length: 101 }, () => ({})) })).status, 400);
  const status = local.localReviewStatus();
  assert.equal(status.pending, 1);
  assert.equal(status.last?.saved, 2);
  assert.equal(status.last?.model, "claude-test");
});

test("两种方式切换：选了命令行，站点自己审，定时任务这次没有活；切回来又有", async () => {
  const put = (mode: unknown) => app.request("/api/plus/ai-mode", { method: "PUT", headers: admin, body: JSON.stringify({ mode }) });
  assert.equal((await put("bridge")).status, 400, "命令行桥接还没配置时不能切过去");
  assert.equal((await put("nonsense")).status, 400);

  Object.assign(process.env, { PLUS_AI_BRIDGE_URL: "http://127.0.0.1:9", PLUS_AI_BRIDGE_TOKEN: "bridge-token-0123456789" });
  assert.deepEqual(local.availableLocalAiModes(), ["bridge", "pull"]);
  assert.equal(local.localAiMode(), "bridge", "两种都配了、没选过时默认实时");
  assert.equal((await put("pull")).status, 200);
  assert.equal(local.localAiMode(), "pull");
  assert.equal(settings.aiReady(), false);
  assert.equal((await put("bridge")).status, 200);
  settings.saveAiSettings({ enabled: true }); // 测试库里总开关默认是关的
  assert.equal(settings.getAiSettings().baseUrl, "http://127.0.0.1:9/v1");
  assert.equal(settings.aiReady(), true);
  assert.deepEqual(settings.publicAiSettings().localModels, ["haiku", "sonnet", "opus"]);
  const idle = await (await app.request("/api/plus/review/pending", { headers: withToken() })).json() as { items: unknown[]; remaining: number; note?: string };
  assert.equal(idle.items.length, 0);
  assert.ok(idle.note);

  assert.equal((await put("pull")).status, 200);
  const back = await (await app.request("/api/plus/review/pending", { headers: withToken() })).json() as { items: { id: number }[] };
  assert.deepEqual(back.items.map((i) => i.id), [ids["r-news"]]);
  // 选中的方式后来不可用了（比如删掉了口令）：自动落到还可用的那种
  delete process.env.PLUS_REVIEW_TOKEN;
  assert.equal(local.localAiMode(), "bridge");
  process.env.PLUS_REVIEW_TOKEN = REVIEW_TOKEN;
});

test("桥接的凭据文件：只认 Claude 相关和代理变量，别的行忽略", async () => {
  const { readAuthEnv } = await import("../bridge/claude-bridge.mjs");
  const dir = mkdtempSync(join(tmpdir(), "plus-auth-env-"));
  try {
    const file = join(dir, "bridge.env");
    writeFileSync(file, "\uFEFF# 注释\nANTHROPIC_BASE_URL=https://gw.example\nANTHROPIC_AUTH_TOKEN='tok-123'\nHTTPS_PROXY=http://127.0.0.1:7897\nPATH=C:\\evil\nNODE_OPTIONS=--require x\nANTHROPIC_MODEL=\n");
    assert.deepEqual(readAuthEnv(file), { ANTHROPIC_BASE_URL: "https://gw.example", ANTHROPIC_AUTH_TOKEN: "tok-123", HTTPS_PROXY: "http://127.0.0.1:7897" });
    assert.deepEqual(readAuthEnv(join(dir, "missing.env")), {});
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("审核模型：默认 sonnet，管理员可切到 haiku / opus / 跟随任务，随 status 和 pending 下发；审核口令切不了", async () => {
  const put = (model: unknown, headers: Record<string, string> = admin) => app.request("/api/plus/ai-review-model", { method: "PUT", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify({ model }) });
  const status = async () => (await (await app.request("/api/plus/review/status", { headers: withToken() })).json()) as { active: boolean; model: string; pending: number };
  await app.request("/api/plus/ai-mode", { method: "PUT", headers: admin, body: JSON.stringify({ mode: "pull" }) });
  assert.equal((await app.request("/api/plus/review/status")).status, 401);
  assert.deepEqual(await status(), { active: true, model: "sonnet", pending: 1, windowHours: 48 });
  assert.deepEqual(settings.publicAiSettings().localReviewModels, ["", "haiku", "sonnet", "opus"]);

  assert.equal((await put("haiku")).status, 200);
  assert.equal((await status()).model, "haiku");
  assert.equal(settings.publicAiSettings().localReviewModel, "haiku");
  const pending = await (await app.request("/api/plus/review/pending", { headers: withToken() })).json() as { model: string };
  assert.equal(pending.model, "haiku");

  assert.equal((await put("")).status, 200, "空字符串 = 跟随定时任务自己的模型");
  assert.equal((await status()).model, "");
  assert.equal((await put("gpt-4o")).status, 400);
  assert.equal((await put(42)).status, 400);
  assert.equal((await status()).model, "", "非法值不改变已有选择");
  assert.equal((await put("opus", withToken())).status >= 400, true, "审核口令不是管理口令");
  assert.equal((await status()).model, "");

  // 切到命令行方式后，定时任务没有活
  await app.request("/api/plus/ai-mode", { method: "PUT", headers: admin, body: JSON.stringify({ mode: "bridge" }) });
  assert.deepEqual(await status(), { active: false, model: "", pending: 0, windowHours: 48 });
});
