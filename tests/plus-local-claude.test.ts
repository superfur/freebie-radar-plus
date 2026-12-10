// freebie-radar-plus 新增：本机 Claude Code 模式（桥接程序 + 站点侧的设置覆盖），不使用 API Key
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";

const TOKEN = "bridge-token-0123456789abcdef";
let bridge: Server;
let bridgeUrl = "";
let closeDb: (() => void) | undefined;
let settings: typeof import("../src/server/enrich/ai-settings.ts");
let get: <T>(sql: string, ...params: unknown[]) => T | undefined;
const calls: { model: string; system: string; user: string }[] = [];
let nextFailure: string | null = null;

before(async () => {
  Object.assign(process.env, {
    DATABASE_PATH: ":memory:", SITE_MODE: "selfhost", NODE_ENV: "test", ADMIN_TOKEN: "",
    AI_BASE_URL: "", AI_MODEL: "", AI_API_KEY: "", PUSH_CHANNEL: "none", ENABLE_SCHEDULER: "false",
  });
  delete process.env.PLUS_AI_BRIDGE_URL;
  const { createBridge } = await import("../bridge/claude-bridge.mjs");
  bridge = createBridge({
    token: TOKEN,
    model: "haiku",
    run: async ({ model, system, user }) => {
      calls.push({ model, system, user });
      if (nextFailure) { const m = nextFailure; nextFailure = null; throw new Error(m); }
      const items = JSON.parse(user) as { index: number; title: string }[];
      // 模型有时会在 JSON 前后带说明文字，站点侧要能抽出数组
      return { text: "判定如下：\n" + JSON.stringify(items.map((it) => ({ index: it.index, keep: !/求|请问/.test(it.title), kind: "freebie", category: "ai", obtain: "free", quality: 4, reason: "测试" }))), usage: { input_tokens: 10, output_tokens: 20 } };
    },
  });
  await new Promise<void>((resolve) => bridge.listen(0, "127.0.0.1", resolve));
  bridgeUrl = `http://127.0.0.1:${(bridge.address() as AddressInfo).port}`;

  const db = await import("../src/server/db.ts");
  db.migrate();
  closeDb = db.closeDb;
  get = db.get as typeof get;
  settings = await import("../src/server/enrich/ai-settings.ts");
});

after(async () => {
  delete process.env.PLUS_AI_BRIDGE_URL;
  delete process.env.PLUS_AI_BRIDGE_TOKEN;
  delete process.env.PLUS_AI_BRIDGE_MODEL;
  await new Promise<void>((resolve) => bridge.close(() => resolve()));
  closeDb?.();
});

const post = (body: unknown, headers: Record<string, string> = { "Content-Type": "application/json", Authorization: "Bearer " + TOKEN }) =>
  fetch(bridgeUrl + "/v1/chat/completions", { method: "POST", headers, body: typeof body === "string" ? body : JSON.stringify(body) });

test("桥接：口令、内容类型、请求体都要对，否则不调用 claude", async () => {
  const good = { model: "haiku", messages: [{ role: "system", content: "s" }, { role: "user", content: "[]" }] };
  const count = calls.length;
  assert.equal((await post(good, { "Content-Type": "application/json" })).status, 401);
  assert.equal((await post(good, { "Content-Type": "application/json", Authorization: "Bearer wrong-token-000000000" })).status, 401);
  assert.equal((await post(good, { "Content-Type": "text/plain", Authorization: "Bearer " + TOKEN })).status, 415);
  assert.equal((await post("not json")).status, 400);
  assert.equal((await post({ model: "haiku", messages: [{ role: "system", content: "只有系统" }] })).status, 400);
  assert.equal((await post({ model: "haiku; rm -rf /", messages: good.messages })).status, 400);
  assert.equal((await fetch(bridgeUrl + "/v1/nope", { headers: { Authorization: "Bearer " + TOKEN } })).status, 404);
  assert.equal(calls.length, count);
  assert.equal(((await (await fetch(bridgeUrl + "/health")).json()) as { ok: boolean }).ok, true);
  const { createBridge } = await import("../bridge/claude-bridge.mjs");
  assert.throws(() => createBridge({ token: "short" }), /PLUS_AI_BRIDGE_TOKEN/);
});

test("桥接：返回 OpenAI 的形状；claude 出错时是 502 并带原因", async () => {
  const res = await post({ messages: [{ role: "system", content: "系统提示" }, { role: "user", content: JSON.stringify([{ index: 0, title: "免费领" }]) }] });
  assert.equal(res.status, 200);
  const body = await res.json() as { model: string; choices: { message: { content: string } }[] };
  assert.equal(body.model, "haiku", "没带 model 时用默认模型");
  assert.match(body.choices[0]!.message.content, /"keep":true/);
  assert.equal(calls.at(-1)!.system, "系统提示");
  nextFailure = "claude 报错：额度用完了";
  const bad = await post({ model: "sonnet", messages: [{ role: "user", content: "[]" }] });
  assert.equal(bad.status, 502);
  assert.match(((await bad.json()) as { error: { message: string } }).error.message, /额度用完了/);
  const models = await (await fetch(bridgeUrl + "/v1/models", { headers: { Authorization: "Bearer " + TOKEN } })).json() as { data: { id: string }[] };
  assert.ok(models.data.some((m) => m.id === "haiku"));
});

test("站点：没设桥接地址时行为不变；设了之后端点、模型、口令都由环境变量决定", async () => {
  const { localAiBridge } = await import("../src/server/enrich/local-ai.ts");
  assert.equal(localAiBridge({}), null);
  assert.equal(localAiBridge({ PLUS_AI_BRIDGE_URL: "ftp://x" }), null);
  assert.deepEqual(localAiBridge({ PLUS_AI_BRIDGE_URL: "http://host.docker.internal:8791/", PLUS_AI_BRIDGE_TOKEN: " t " }), { baseUrl: "http://host.docker.internal:8791/v1", token: "t", model: "sonnet" });
  assert.equal(localAiBridge({ PLUS_AI_BRIDGE_URL: "http://h:1/custom/v1", PLUS_AI_BRIDGE_MODEL: "sonnet" })!.baseUrl, "http://h:1/custom/v1");

  // 模拟之前用服务商密钥的状态
  settings.saveAiSettings({ enabled: true, baseUrl: "https://api.deepseek.com", apiKey: "sk-old-provider-key", model: "deepseek-flash", timeoutSec: 15, concurrency: 4 });
  assert.equal(settings.getAiSettings().apiKey, "sk-old-provider-key");
  assert.equal(settings.publicAiSettings().localClaude, false);

  Object.assign(process.env, { PLUS_AI_BRIDGE_URL: bridgeUrl, PLUS_AI_BRIDGE_TOKEN: TOKEN, PLUS_AI_BRIDGE_MODEL: "haiku" });
  const s = settings.getAiSettings();
  assert.equal(s.baseUrl, bridgeUrl + "/v1");
  assert.equal(s.model, "haiku");
  assert.equal(s.apiKey, TOKEN);
  assert.equal(s.protocol, "");
  assert.equal(s.timeoutSec, 150);
  assert.equal(s.concurrency, 2);
  assert.equal(settings.aiReady(), true);
  const pub = settings.publicAiSettings();
  assert.equal(pub.localClaude, true);
  assert.equal(pub.hasKey, false);
  assert.equal(pub.keyHint, "");
  assert.ok(!JSON.stringify(pub).includes(TOKEN), "桥接口令不出现在给前端的数据里");
});

test("站点：启动清理把库里的旧密钥删掉；之后网页提交的密钥和端点也不落库", () => {
  const stored = () => JSON.parse(get<{ value: string }>("SELECT value FROM settings WHERE key='ai'")!.value) as { apiKey: string; baseUrl: string; batchSize: number };
  assert.equal(stored().apiKey, "sk-old-provider-key");
  assert.equal(settings.purgeStoredAiKeyForLocalMode(), true);
  assert.equal(stored().apiKey, "");
  assert.equal(stored().baseUrl, "");
  assert.equal(settings.purgeStoredAiKeyForLocalMode(), false, "第二次没有可清的");
  const saved = settings.saveAiSettings({ apiKey: "sk-sneaky", baseUrl: "https://evil.example/v1", model: "x", batchSize: 9 });
  assert.equal(stored().apiKey, "");
  assert.equal(stored().baseUrl, "");
  assert.equal(stored().batchSize, 9, "其它选项照常保存");
  assert.equal(saved.baseUrl, bridgeUrl + "/v1");
  assert.ok(!JSON.stringify(stored()).includes(TOKEN), "桥接口令不落库");
});

test("端到端：站点的审核请求经桥接走到 claude，再把判定取回来", async () => {
  const count = calls.length;
  const map = await settings.reviewItems([
    { externalId: "a", url: "https://example.com/a", title: "招行红包2000份", summary: "" },
    { externalId: "b", url: "https://example.com/b", title: "免费领一个月会员", summary: "" },
  ]);
  assert.ok(map);
  assert.equal(map.size, 2);
  assert.equal(map.get(0)?.keep, true);
  assert.ok(calls.length > count);
  assert.equal(calls.at(-1)!.model, "haiku");
  assert.match(calls.at(-1)!.system, /category/);

  // 连通测试：桥接在 127.0.0.1 上，不能被「禁止内网地址」的校验挡住；草稿里的外部端点和密钥被忽略
  const tested = await settings.testAiConnection({ baseUrl: "https://evil.example/v1", apiKey: "sk-x", model: "gpt" });
  assert.equal(tested.ok, true, tested.error);
  assert.equal(tested.model, "haiku");
  assert.equal((await settings.listAvailableModels()).ok, false);
});

test("模型切换：网页上只能在 haiku / sonnet / opus 里选，选了就随请求带给桥接；其它名字被忽略", async () => {
  const stored = () => (JSON.parse(get<{ value: string }>("SELECT value FROM settings WHERE key='ai'")!.value) as { model: string }).model;
  assert.deepEqual(settings.publicAiSettings().localModels, ["haiku", "sonnet", "opus"]);
  assert.equal(settings.saveAiSettings({ model: "opus" }).model, "opus");
  assert.equal(stored(), "opus");
  assert.equal(settings.getAiSettings().model, "opus");
  assert.equal(settings.saveAiSettings({ model: "gpt-4o" }).model, "opus", "不认识的模型名不生效");
  assert.equal(settings.saveAiSettings({ batchSize: 6 }).model, "opus", "保存别的选项不会把模型冲掉");
  await settings.reviewItems([{ externalId: "m", url: "https://example.com/m", title: "免费领一个月会员", summary: "" }]);
  assert.equal(calls.at(-1)!.model, "opus");
  assert.equal(settings.purgeStoredAiKeyForLocalMode(), false, "选过的模型不算残留配置，重启不清");
  assert.equal(stored(), "opus");
  // 连通测试可以直接试还没保存的模型
  const tested = await settings.testAiConnection({ model: "sonnet" });
  assert.equal(tested.model, "sonnet");
  assert.equal(stored(), "opus");
  // 没选过模型时用环境变量里的默认值；环境变量也没设就是 sonnet
  const { applyLocalAi, localAiBridge } = await import("../src/server/enrich/local-ai.ts");
  assert.equal(applyLocalAi({ ...settings.getAiSettings(), model: "" }, localAiBridge({ PLUS_AI_BRIDGE_URL: "http://h:1" })!).model, "sonnet");
});
