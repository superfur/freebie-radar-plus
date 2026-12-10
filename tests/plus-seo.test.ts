// freebie-radar-plus 新增：SEO 前台（/deals、/item/:id、sitemap、robots）
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { Hono } from "hono";

let app: Hono;
let closeDb: (() => void) | undefined;
let run: (sql: string, ...params: unknown[]) => unknown;
let get: <T>(sql: string, ...params: unknown[]) => T | undefined;
let clearSeoCache: () => void;
const ids: Record<string, number> = {};

before(async () => {
  Object.assign(process.env, {
    DATABASE_PATH: ":memory:", SITE_MODE: "selfhost", NODE_ENV: "test", ADMIN_TOKEN: "",
    AI_BASE_URL: "", AI_MODEL: "", PUSH_CHANNEL: "none", ENABLE_SCHEDULER: "false", PUBLIC_BASE_URL: "https://deals.example.com/",
  });
  const db = await import("../src/server/db.ts");
  const { ensureSources, ingestItems } = await import("../src/server/collectors/index.ts");
  const { registerApi } = await import("../src/server/routes.ts");
  const seo = await import("../src/server/seo.ts");
  db.migrate();
  ensureSources();
  closeDb = db.closeDb;
  run = db.run as typeof run;
  get = db.get as typeof get;
  clearSeoCache = seo.clearSeoCache;

  const fixtures: [string, string, string, number | null, number][] = [
    // externalId, title, category, price, aiKeep
    ["seo-coupon", "空刻意面6份 <b>56.8元</b> & 包邮", "coupon", 56.8, 1],
    ["seo-takeout", "美团外卖神券 满30减15", "takeout", null, 1],
    ["seo-rejected", "被判拒的好价", "coupon", 9.9, 0],
    ["seo-vps", "RackNerd 年付 VPS", "vps", 80, 1],
  ];
  for (const [externalId, title, category, price, aiKeep] of fixtures) {
    ingestItems("xianbao-push", [{ externalId, title, summary: "到手价很低，</script><script>alert(1)</script>", url: `https://example.com/seo/${externalId}` }]);
    run("UPDATE items SET kind='deal',category=?,price=?,is_free=0,obtain='paid',ai_keep=?,score=80,published_at=?,expires_at=NULL,status='active' WHERE external_id=?",
      category, price, aiKeep, new Date(Date.now() - 3_600_000).toISOString(), externalId);
    ids[externalId] = get<{ id: number }>("SELECT id FROM items WHERE external_id=?", externalId)!.id;
  }
  // 入库时标题会被清洗掉标签；这里直接写库，模拟「库里真有尖括号」的最坏情况来验证输出转义
  run("UPDATE items SET title=? WHERE external_id='seo-coupon'", "空刻意面6份 <b>56.8元</b> & 包邮");
  app = new Hono();
  registerApi(app);
  seo.registerSeo(app);
});

after(() => closeDb?.());

test("/deals 列出大众羊毛条目：不含其它分类和 AI 拒绝的，标题做了转义", async () => {
  const res = await app.request("/deals");
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type") ?? "", /text\/html/);
  const html = await res.text();
  assert.ok(html.includes(`/item/${ids["seo-coupon"]}`));
  assert.ok(html.includes(`/item/${ids["seo-takeout"]}`));
  assert.ok(!html.includes(`/item/${ids["seo-rejected"]}`), "AI 拒绝的条目不该出现");
  assert.ok(!html.includes(`/item/${ids["seo-vps"]}`), "VPS 不属于大众羊毛");
  assert.ok(html.includes("空刻意面6份 &lt;b&gt;56.8元&lt;/b&gt; &amp; 包邮"));
  assert.ok(!html.includes("<b>56.8元</b>"));
  assert.ok(html.includes('<link rel="canonical" href="https://deals.example.com/deals">'));
  assert.ok(html.includes('"@type":"ItemList"'));
});

test("/deals/<分类> 只出该分类；未知分类和越界页码是 404", async () => {
  const html = await (await app.request("/deals/takeout")).text();
  assert.ok(html.includes(`/item/${ids["seo-takeout"]}`));
  assert.ok(!html.includes(`/item/${ids["seo-coupon"]}`));
  assert.equal((await app.request("/deals/takeout?page=0")).status, 404);
  assert.equal((await app.request("/deals/takeout?page=9")).status, 404);
  assert.equal((await app.request("/deals/takeout?page=abc")).status, 404);
});

test("/item/:id 详情：结构化数据带价格，外链加 nofollow sponsored，脚本注入被转义", async () => {
  const res = await app.request(`/item/${ids["seo-coupon"]}`);
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.ok(html.includes('"@type":"Product"'));
  assert.ok(html.includes('"price":56.8'));
  assert.ok(html.includes('"priceCurrency":"CNY"'));
  assert.ok(html.includes('rel="nofollow sponsored noopener noreferrer"'));
  assert.ok(html.includes(`<link rel="canonical" href="https://deals.example.com/item/${ids["seo-coupon"]}">`));
  assert.ok(!html.includes("<script>alert(1)</script>"), "摘要里的脚本不能原样输出");
  assert.ok(!/<\/script><script>alert/.test(html), "JSON-LD 里的 </script> 必须被转义");
  // 没有价格的条目用 Article
  const plain = await (await app.request(`/item/${ids["seo-takeout"]}`)).text();
  assert.ok(plain.includes('"@type":"Article"'));
});

test("/item/:id：AI 拒绝、不存在、非法 id 都是 404", async () => {
  assert.equal((await app.request(`/item/${ids["seo-rejected"]}`)).status, 404);
  assert.equal((await app.request("/item/99999999")).status, 404);
  assert.equal((await app.request("/item/abc")).status, 404);
  assert.equal((await app.request("/item/0")).status, 404);
});

test("条目下线后，缓存过期即 404", async () => {
  const id = ids["seo-takeout"]!;
  assert.equal((await app.request(`/item/${id}`)).status, 200);
  run("UPDATE items SET ai_keep=0 WHERE id=?", id);
  clearSeoCache();
  assert.equal((await app.request(`/item/${id}`)).status, 404);
  run("UPDATE items SET ai_keep=1 WHERE id=?", id);
  clearSeoCache();
});

test("sitemap.xml 与 robots.txt", async () => {
  const sitemap = await app.request("/sitemap.xml");
  assert.equal(sitemap.status, 200);
  assert.match(sitemap.headers.get("content-type") ?? "", /xml/);
  const xml = await sitemap.text();
  assert.ok(xml.includes("<loc>https://deals.example.com/deals</loc>"));
  assert.ok(xml.includes(`<loc>https://deals.example.com/item/${ids["seo-coupon"]}</loc>`));
  assert.ok(!xml.includes(`/item/${ids["seo-rejected"]}<`));
  const robots = await (await app.request("/robots.txt")).text();
  assert.ok(robots.includes("Sitemap: https://deals.example.com/sitemap.xml"));
  assert.ok(robots.includes("Disallow: /api/"));
});

test("工具函数：只放行 http(s) 地址", async () => {
  const { safeHttpUrl, escapeHtml } = await import("../src/server/seo.ts");
  assert.equal(safeHttpUrl("javascript:alert(1)"), null);
  assert.equal(safeHttpUrl("data:text/html,x"), null);
  assert.equal(safeHttpUrl("https://u.jd.com/abc"), "https://u.jd.com/abc");
  assert.equal(escapeHtml(`<a href="x">'&`), "&lt;a href=&quot;x&quot;&gt;&#39;&amp;");
});
