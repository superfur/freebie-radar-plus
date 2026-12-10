// freebie-radar-plus 新增：每日选稿、公众号排版、发布到云服务器接口（publisher/）
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { Hono } from "hono";

let app: Hono;
let closeDb: (() => void) | undefined;
let run: (sql: string, ...params: unknown[]) => unknown;
let picks: typeof import("../src/server/picks.ts");
let publisher: Server;
let publisherUrl = "";
let dataDir = "";
const TOKEN = "test-publish-token-0123456789";
const ids: Record<string, number> = {};
let today = "";

before(async () => {
  Object.assign(process.env, {
    DATABASE_PATH: ":memory:", SITE_MODE: "selfhost", NODE_ENV: "test", ADMIN_TOKEN: "",
    AI_BASE_URL: "", AI_MODEL: "", PUSH_CHANNEL: "none", ENABLE_SCHEDULER: "false",
  });
  delete process.env.PLUS_PUBLISH_URL;
  delete process.env.PLUS_PUBLISH_TOKEN;
  const db = await import("../src/server/db.ts");
  const { ensureSources, ingestItems } = await import("../src/server/collectors/index.ts");
  const { registerApi } = await import("../src/server/routes.ts");
  picks = await import("../src/server/picks.ts");
  db.migrate();
  ensureSources();
  picks.resetPicksSchemaCache();
  closeDb = db.closeDb;
  run = db.run as typeof run;
  today = picks.todayInBeijing();

  // externalId, title, category, kind, price, aiKeep, score, hoursAgo
  const fixtures: [string, string, string, string, number | null, number | null, number, number][] = [
    ["p-coupon-hi", "空刻意面6份 56.8元", "coupon", "deal", 56.8, 1, 90, 2],
    ["p-coupon-lo", "得力打印纸 15.9元", "coupon", "deal", 15.9, 1, 60, 2],
    ["p-takeout", "美团外卖神券 满30减15", "takeout", "deal", null, 1, 70, 3],
    ["p-cashback", "山东建行5元立减金", "cashback", "freebie", null, 1, 75, 3],
    ["p-freebie", "某云服务器免费领一年", "cloud", "freebie", null, 1, 88, 4],
    ["p-rejected", "被 AI 拒绝的好价 9.9元", "coupon", "deal", 9.9, 0, 99, 1],
    ["p-old", "三天前的好价 1元", "coupon", "deal", 1, 1, 99, 80],
    ["p-expired", "已过期的好价 2元", "coupon", "deal", 2, 1, 99, 1],
  ];
  for (const [externalId, title, category, kind, price, aiKeep, score, hoursAgo] of fixtures) {
    ingestItems("xianbao-push", [{ externalId, title, summary: "说明文字", url: `https://example.com/p/${externalId}` }]);
    const seen = new Date(Date.now() - hoursAgo * 3_600_000).toISOString();
    run(
      "UPDATE items SET category=?,kind=?,price=?,is_free=?,ai_keep=?,score=?,status='active',first_seen_at=?,published_at=?,expires_at=?,ai=? WHERE external_id=?",
      category, kind, price, kind === "freebie" ? 1 : 0, aiKeep, score, seen, seen,
      externalId === "p-expired" ? new Date(Date.now() - 60_000).toISOString() : null,
      JSON.stringify({ keep: aiKeep !== 0, reason: "AI 给的一句话理由" }), externalId,
    );
    ids[externalId] = (db.get as (sql: string, ...p: unknown[]) => { id: number } | undefined)("SELECT id FROM items WHERE external_id=?", externalId)!.id;
  }

  app = new Hono();
  registerApi(app);
  picks.registerPicks(app);

  dataDir = mkdtempSync(join(tmpdir(), "plus-publisher-"));
  const { createServer } = await import("../publisher/server.mjs");
  publisher = createServer({ publishToken: TOKEN, dataDir, rateLimit: 1000 });
  await new Promise<void>((resolve) => publisher.listen(0, "127.0.0.1", resolve));
  publisherUrl = `http://127.0.0.1:${(publisher.address() as AddressInfo).port}`;
});

after(async () => {
  await new Promise<void>((resolve) => publisher.close(() => resolve()));
  rmSync(dataDir, { recursive: true, force: true });
  closeDb?.();
});

const sectionIds = (sections: { key: string; items: { id: number }[] }[], key: string) => sections.find((s) => s.key === key)?.items.map((i) => i.id) ?? [];

test("自动候选：按版块分组、按分数排序，排除 AI 拒绝、过期和 36 小时以前的", () => {
  const sections = picks.buildCandidates(today);
  assert.deepEqual(sections.map((s) => s.key), ["freebie", "coupon", "takeout", "cashback"]);
  assert.deepEqual(sectionIds(sections, "coupon"), [ids["p-coupon-hi"], ids["p-coupon-lo"]]);
  assert.deepEqual(sectionIds(sections, "takeout"), [ids["p-takeout"]]);
  assert.deepEqual(sectionIds(sections, "cashback"), [ids["p-cashback"]]);
  assert.deepEqual(sectionIds(sections, "freebie"), [ids["p-freebie"]]);
  const item = sections.find((s) => s.key === "coupon")!.items[0]!;
  assert.equal(item.price, 56.8);
  assert.equal(item.note, "AI 给的一句话理由");
  assert.equal(item.categoryLabel, "电商好价");
});

test("日期校验与北京时间的今天", () => {
  assert.equal(picks.isValidDate("2026-12-10"), true);
  assert.equal(picks.isValidDate("2026-02-30"), false);
  assert.equal(picks.isValidDate("2026-1-1"), false);
  assert.equal(picks.isValidDate("../etc"), false);
  assert.equal(picks.todayInBeijing(new Date("2026-12-09T17:00:00Z")), "2026-12-10");
});

test("保存稿件：只认 id / 标题 / 点评，价格和链接从库里重取；重复和不存在的条目丢弃", () => {
  const result = picks.normalizeDoc(today, {
    title: "今日精选", intro: "开头", outro: "结尾",
    sections: [{ key: "coupon", label: "好价", items: [
      { id: ids["p-coupon-lo"], title: "改过的标题", note: "我的点评", price: 0.01, url: "https://evil.example/x" },
      { id: ids["p-coupon-lo"] },
      { id: 99999999 },
    ] }],
  });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  const items = result.doc.sections[0]!.items;
  assert.equal(items.length, 1);
  assert.equal(items[0]!.title, "改过的标题");
  assert.equal(items[0]!.note, "我的点评");
  assert.equal(items[0]!.price, 15.9);
  assert.equal(items[0]!.url, "https://example.com/p/p-coupon-lo");
  assert.equal(picks.normalizeDoc(today, { sections: "x" }).ok, false);
  assert.equal(picks.normalizeDoc(today, { sections: [{ key: "Bad Key", items: [] }] }).ok, false);
  assert.equal(picks.normalizeDoc(today, { sections: [{ key: "a", items: [{ id: "abc" }] }] }).ok, false);
});

test("排版：三种格式都有内容，HTML 做了转义，空版块不输出", () => {
  const doc = picks.normalizeDoc(today, {
    title: "精选 <script>", intro: "第一行\n第二行", outro: "结尾",
    sections: [
      { key: "coupon", label: "电商好价", items: [{ id: ids["p-coupon-hi"], title: "意面 <b>特价</b>", note: "值得 & 买" }] },
      { key: "takeout", label: "外卖到店", items: [] },
    ],
  });
  assert.ok(doc.ok);
  if (!doc.ok) return;
  const out = picks.renderDoc(doc.doc);
  assert.ok(out.html.includes("意面 &lt;b&gt;特价&lt;/b&gt;"));
  assert.ok(out.html.includes("值得 &amp; 买"));
  assert.ok(!out.html.includes("<b>特价</b>"));
  assert.ok(out.html.includes("¥56.8"));
  assert.ok(out.html.includes("第一行<br>第二行"));
  assert.ok(!out.html.includes("外卖到店"), "没有条目的版块不出现");
  assert.ok(out.markdown.startsWith("# 精选 <script>"));
  assert.ok(out.markdown.includes("1. **意面 <b>特价</b>**（¥56.8）"));
  assert.ok(out.text.includes("【电商好价】"));
  assert.ok(out.text.includes("https://example.com/p/p-coupon-hi"));
});

test("接口：读取默认稿、保存、再读取；没配发布地址时发布返回 400", async () => {
  const first = await (await app.request(`/api/plus/picks/today`)).json() as { date: string; saved: boolean; doc: { sections: { key: string; items: { id: number }[] }[] }; publish: { configured: boolean } };
  assert.equal(first.date, today);
  assert.equal(first.saved, false);
  assert.equal(first.publish.configured, false);
  assert.deepEqual(sectionIds(first.doc.sections, "coupon"), [ids["p-coupon-hi"], ids["p-coupon-lo"]]);

  const put = await app.request(`/api/plus/picks/${today}`, {
    method: "PUT", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title: "手动稿", intro: "", outro: "", sections: [{ key: "coupon", label: "电商好价", items: [{ id: ids["p-coupon-lo"], note: "只留这一条" }] }] }),
  });
  assert.equal(put.status, 200);
  const saved = await (await app.request(`/api/plus/picks/${today}`)).json() as { saved: boolean; doc: { title: string; sections: { key: string; items: { id: number }[] }[] }; candidates: { key: string; items: unknown[] }[]; rendered: { text: string } };
  assert.equal(saved.saved, true);
  assert.equal(saved.doc.title, "手动稿");
  assert.deepEqual(sectionIds(saved.doc.sections, "coupon"), [ids["p-coupon-lo"]]);
  assert.equal(saved.candidates.find((s) => s.key === "coupon")!.items.length, 2, "候选仍然完整，方便再勾回来");
  assert.ok(saved.rendered.text.includes("只留这一条"));

  assert.equal((await app.request(`/api/plus/picks/2026-13-40`)).status, 400);
  assert.equal((await app.request(`/api/plus/picks/${today}/publish`, { method: "POST" })).status, 400);
});

test("端到端：发布到云端接口程序，再从只读接口读回来", async () => {
  process.env.PLUS_PUBLISH_URL = publisherUrl + "/";
  process.env.PLUS_PUBLISH_TOKEN = TOKEN;
  const res = await app.request(`/api/plus/picks/${today}/publish`, { method: "POST" });
  assert.equal(res.status, 200);
  const body = await res.json() as { ok: boolean; message: string; publishedAt: string | null };
  assert.equal(body.ok, true);
  assert.ok(body.publishedAt);

  const latest = await (await fetch(publisherUrl + "/v1/daily/latest")).json() as { date: string; title: string; count: number; sections: { key: string; items: Record<string, unknown>[] }[] };
  assert.equal(latest.date, today);
  assert.equal(latest.title, "手动稿");
  assert.equal(latest.count, 1);
  const item = latest.sections[0]!.items[0]!;
  assert.equal(item.url, "https://example.com/p/p-coupon-lo");
  assert.equal(item.price, 15.9);
  assert.ok(!("sourceId" in item) && !("score" in item), "内部字段不对外");

  const text = await (await fetch(publisherUrl + "/v1/daily/latest?format=text")).text();
  assert.ok(text.includes("只留这一条"));
  const html = await fetch(publisherUrl + `/v1/daily/${today}?format=html`);
  assert.match(html.headers.get("content-type") ?? "", /text\/html/);
  const list = await (await fetch(publisherUrl + "/v1/daily")).json() as { items: { date: string; count: number }[] };
  assert.deepEqual(list.items.map((i) => i.date), [today]);
  const flat = await (await fetch(publisherUrl + "/v1/items/latest?section=coupon")).json() as { items: { section: string }[] };
  assert.equal(flat.items.length, 1);
  assert.equal(flat.items[0]!.section, "coupon");
});

test("云端接口程序：密钥不对、坏数据、未知路径都被拒绝", async () => {
  const post = (body: unknown, token = TOKEN) => fetch(publisherUrl + "/v1/publish", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + token }, body: typeof body === "string" ? body : JSON.stringify(body) });
  assert.equal((await post({ date: today, sections: [] }, "wrong-token")).status, 401);
  assert.equal((await fetch(publisherUrl + "/v1/publish", { method: "POST", body: "{}" })).status, 401);
  assert.equal((await post("not json")).status, 400);
  assert.equal((await post({ date: "../../etc/passwd", sections: [] })).status, 400);
  assert.equal((await post({ date: today, sections: [{ key: "a", items: [] }] })).status, 400, "没有条目不收");
  assert.equal((await post({ date: today, sections: [{ key: "a", items: [{ title: "x", url: "javascript:alert(1)" }] }] })).status, 400, "非 http 链接的条目被丢弃后为空");
  assert.equal((await fetch(publisherUrl + "/v1/daily/2020-01-01")).status, 404);
  assert.equal((await fetch(publisherUrl + "/v1/daily/..%2F..%2Fsecret")).status, 404);
  assert.equal((await fetch(publisherUrl + "/v1/nope")).status, 404);
  assert.equal((await fetch(publisherUrl + "/v1/daily/latest?format=exe")).status, 400);
  assert.equal((await fetch(publisherUrl + "/health")).status, 200);
});

test("云端接口程序：设了读取密钥后，不带密钥读不到", async () => {
  const { createServer } = await import("../publisher/server.mjs");
  const dir = mkdtempSync(join(tmpdir(), "plus-publisher-read-"));
  const server = createServer({ publishToken: TOKEN, readToken: "read-secret", dataDir: dir });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    assert.equal((await fetch(base + "/v1/daily")).status, 401);
    assert.equal((await fetch(base + "/v1/daily?token=read-secret")).status, 200);
    assert.equal((await fetch(base + "/v1/daily", { headers: { Authorization: "Bearer read-secret" } })).status, 200);
    assert.throws(() => createServer({ publishToken: "short", dataDir: dir }), /PUBLISH_TOKEN/);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    rmSync(dir, { recursive: true, force: true });
  }
});

test("定时自动发布：没到点不发，到点后发一次，当天不重复", async () => {
  const { createServer } = await import("../publisher/server.mjs");
  const dir = mkdtempSync(join(tmpdir(), "plus-publisher-auto-"));
  const server = createServer({ publishToken: TOKEN, dataDir: dir });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const env = { PLUS_PUBLISH_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, PLUS_PUBLISH_TOKEN: TOKEN, PLUS_PUBLISH_AUTO_HOUR: "9" } as NodeJS.ProcessEnv;
  try {
    run("DELETE FROM plus_picks");
    const day = `${today}T`;
    assert.equal(await picks.autoPublishTick(new Date(day + "00:30:00Z"), env), null, "北京时间 8:30，还没到 9 点");
    const line = await picks.autoPublishTick(new Date(day + "01:30:00Z"), env);
    assert.match(line ?? "", /已发布/);
    assert.equal(await picks.autoPublishTick(new Date(day + "02:30:00Z"), env), null, "当天已发布，不重复");
    assert.equal(await picks.autoPublishTick(new Date(day + "01:30:00Z"), { ...env, PLUS_PUBLISH_AUTO_HOUR: "" }), null, "没设小时就不自动发");
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    rmSync(dir, { recursive: true, force: true });
  }
});
