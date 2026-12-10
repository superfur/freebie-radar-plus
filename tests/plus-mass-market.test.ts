// freebie-radar-plus 新增：大众羊毛三个细分类的规则分类与形态判定
import test from "node:test";
import assert from "node:assert/strict";
import { CATEGORY_KEYS, CATEGORY_GROUPS, isConsumerCategory } from "../src/shared/taxonomy.ts";
import { DEFAULT_CHANNELS, categoriesForPreset } from "../src/shared/channels.ts";
import { classify, demoteEditorialGoods } from "../src/server/enrich/index.ts";

test("新分类进了词表，且每个分类只属于一个分组", () => {
  for (const key of ["coupon", "takeout", "cashback"] as const) assert.ok(CATEGORY_KEYS.includes(key));
  const grouped = CATEGORY_GROUPS.flatMap((g) => g.categories);
  assert.equal(grouped.length, new Set(grouped).size);
  assert.deepEqual([...grouped].sort(), [...CATEGORY_KEYS].sort());
});

test("大众羊毛频道排在最后，原有 8 个频道的顺序不变", () => {
  assert.deepEqual(DEFAULT_CHANNELS.map((c) => c.key), ["verified", "free", "offline", "news", "opensource", "deal", "info", "pan", "mass"]);
  assert.deepEqual(categoriesForPreset("mass"), ["goods", "coupon", "takeout", "cashback"]);
});

test("规则分类：外卖 / 支付返利 / 电商好价 各归各类", () => {
  assert.equal(classify("美团外卖神券 满30减15 今天可领", "").category, "takeout");
  assert.equal(classify("瑞幸 9.9 咖啡券 新一期", "").category, "takeout");
  assert.equal(classify("云闪付 62 节 立减金 满10减5", "").category, "cashback");
  assert.equal(classify("招行信用卡 还款券 月月刷", "").category, "cashback");
  assert.equal(classify("京东 百亿补贴 领券满减 到手价 199", "").category, "coupon");
});

test("消费类分类共用 goods 的测评降级：没价格没促销的测评文不留在羊毛分类", () => {
  for (const cat of ["goods", "coupon", "takeout", "cashback"]) {
    assert.equal(isConsumerCategory(cat), true);
    assert.equal(demoteEditorialGoods(cat, "info", { title: "三款咖啡机横评：哪台值得买", summary: "" }), "tech");
  }
  assert.equal(isConsumerCategory("vps"), false);
});

import { mapXianbaoTip, xianbaoCategoryHint } from "../src/server/collectors/xianbao.ts";

test("线报酷：栏目名映射到分类提示", () => {
  assert.equal(xianbaoCategoryHint("好单线报-食品饮料-外卖团购"), "takeout");
  assert.equal(xianbaoCategoryHint("好单线报-运动户外-京东"), "coupon");
  assert.equal(xianbaoCategoryHint("微博线报-银行活动"), "cashback");
  assert.equal(xianbaoCategoryHint("微博超话"), null);
});

test("线报酷：一条线报转成标准条目，坏数据丢弃", () => {
  const item = mapXianbaoTip({
    id: 7712482, title: " 太粮华稻五常大米 33.89元 ", content: "拼多多该商品正在促销，\n最终到手价33.89元/件", shijianchuo: 1796862067,
    content_html: '<p>x</p><img referrerpolicy="no-referrer" src="https://img.example.com/a.jpg?x=1&amp;y=2">',
    catename: "好单线报-食品饮料-拼多多", cate_names: ["食品饮料"], subcate_names: ["米面粮油"], price: 33.89, louzhu: "发报员G", url: "/haodan/7712482.html",
  });
  assert.ok(item);
  assert.equal(item.externalId, "7712482");
  assert.equal(item.url, "https://new.xianbao.fun/haodan/7712482.html");
  assert.equal(item.title, "太粮华稻五常大米 33.89元");
  assert.equal(item.summary, "拼多多该商品正在促销， 最终到手价33.89元/件");
  assert.equal(item.categoryHint, "coupon");
  assert.equal(item.kindHint, "deal");
  assert.equal(item.imageUrl, "https://img.example.com/a.jpg?x=1&y=2");
  assert.equal(item.publishedAt, new Date(1796862067 * 1000).toISOString());
  // 站外绝对地址、缺标题、缺 id 都不收
  assert.equal(mapXianbaoTip({ id: 1, title: "x", url: "https://evil.example/x" }), null);
  assert.equal(mapXianbaoTip({ id: 2, title: "  ", url: "/a.html" }), null);
  assert.equal(mapXianbaoTip({ title: "x", url: "/a.html" } as never), null);
});

import { enrichItem } from "../src/server/enrich/index.ts";

test("条目级消费类提示与来源价格：商品线报归入电商好价并带上到手价", () => {
  const item = enrichItem(
    { externalId: "1", url: "https://new.xianbao.fun/haodan/1.html", title: "蕉下男士渔夫帽防紫外线遮阳帽 199元", summary: "", categoryHint: "coupon", kindHint: "deal", price: 199 },
    "xianbao-push",
  );
  assert.ok(item);
  assert.equal(item.category, "coupon");
  assert.equal(item.kind, "deal");
  assert.equal(item.price, 199);
});

test("关键词已落在消费类或实物福利时不被条目提示覆盖；没有条目提示时行为不变", () => {
  const takeout = enrichItem(
    { externalId: "2", url: "https://new.xianbao.fun/haodan/2.html", title: "美团外卖神券 满30减15 今天可领", summary: "", categoryHint: "coupon", price: 15 },
    "xianbao-push",
  );
  assert.equal(takeout?.category, "takeout");
  const plain = enrichItem({ externalId: "3", url: "https://example.com/3", title: "RackNerd 黑五 VPS 年付 10.99 美元", summary: "" }, "rss-lowendbox");
  assert.equal(plain?.category, "vps");
});

test("来源价格只兜底：标题已判定免费时不写入价格", () => {
  const free = enrichItem({ externalId: "4", url: "https://example.com/4", title: "免费领取 一个月会员", summary: "", price: 30 }, "xianbao-push");
  assert.equal(free?.price, 0);
  assert.equal(free?.isFree, true);
});
