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

import { mapXianbaoLifeOffer, mapXianbaoTip, xianbaoCategoryHint } from "../src/server/collectors/xianbao.ts";

test("线报酷：栏目名映射到分类提示", () => {
  assert.equal(xianbaoCategoryHint("好单线报-生活服务-外卖团购"), "takeout");
  assert.equal(xianbaoCategoryHint("好单线报-运动户外-京东"), "coupon");
  assert.equal(xianbaoCategoryHint("微博线报-银行活动"), "cashback");
  assert.equal(xianbaoCategoryHint("赚客吧"), null);
});

test("线报酷：官方接口的一条线报转成标准条目，坏数据丢弃", () => {
  const item = mapXianbaoTip({
    id: 7712569, title: " TCL自营空调 3199元 ", content: "3199元\nTCL自营空调", published_at: 1796863270,
    content_html: '<p>x</p><img referrerpolicy="no-referrer" src="https://img.example.com/a.jpg?x=1&amp;y=2">',
    category: { id: 30, name: "好单线报-家用电器-京东" }, price: 3199, author: "发报员Z", url: "https://new.xianbao.fun/haodan/7712569.html",
  });
  assert.ok(item);
  assert.equal(item.externalId, "7712569");
  assert.equal(item.url, "https://new.xianbao.fun/haodan/7712569.html");
  assert.equal(item.title, "TCL自营空调 3199元");
  assert.equal(item.summary, "3199元到手 · 3199元 TCL自营空调");
  assert.deepEqual(item.tags, ["好单线报", "家用电器", "京东"]);
  assert.equal(item.categoryHint, "coupon");
  assert.equal(item.kindHint, "deal");
  assert.equal(item.price, 3199);
  assert.equal(item.imageUrl, "https://img.example.com/a.jpg?x=1&y=2");
  assert.equal(item.publishedAt, new Date(1796863270 * 1000).toISOString());
  // 社区线报：没有栏目提示，也没有价格
  const tip = mapXianbaoTip({ id: 1, title: "工行1元立减金", content: "不限号", category: { name: "赚客吧" }, price: null, url: "/zuankeba/1.html" });
  assert.equal(tip?.categoryHint, null);
  assert.equal(tip?.kindHint, null);
  assert.equal(tip?.price, null);
  assert.equal(tip?.url, "https://new.xianbao.fun/zuankeba/1.html");
  // 站外地址、缺标题、缺 id 都不收
  assert.equal(mapXianbaoTip({ id: 1, title: "x", url: "https://evil.example/x" }), null);
  assert.equal(mapXianbaoTip({ id: 1, title: "x", url: "https://new.xianbao.fun.evil.example/x" }), null);
  assert.equal(mapXianbaoTip({ id: 2, title: "  ", url: "/a.html" }), null);
  assert.equal(mapXianbaoTip({ title: "x", url: "/a.html" } as never), null);
});

test("线报酷：生活优惠活动转成条目，截止日期按北京时间当天结束", () => {
  const item = mapXianbaoLifeOffer({ act_id: 3, act_name: "饿了么红包节天天领红包活动", cate_name: "淘宝闪购", desc: "饿了么外卖红包天天领", img: "https://img.example.com/b.png", start_date: "2020-12-10", end_date: "2030-12-10", h5: "https://u.ele.me/kA2Kc1jw" });
  assert.ok(item);
  assert.equal(item.externalId, "life-3");
  assert.equal(item.url, "https://u.ele.me/kA2Kc1jw");
  assert.equal(item.summary, "饿了么外卖红包天天领 · 淘宝闪购");
  assert.equal(item.categoryHint, "takeout");
  assert.equal(item.publishedAt, null);
  assert.equal(item.expiresAt, "2030-12-10T15:59:59.000Z");
  assert.equal(mapXianbaoLifeOffer({ act_id: 4, act_name: "x", h5: "javascript:alert(1)" }), null);
  assert.equal(mapXianbaoLifeOffer({ act_id: 5, act_name: " ", h5: "https://a.example/" }), null);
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

test("没有标价的外卖红包 / 银行立减金不被降级成资讯；带测评词的标题仍然降级", () => {
  assert.equal(demoteEditorialGoods("takeout", "info", { title: "饿了么红包节天天领红包活动", summary: "" }), "takeout");
  assert.equal(demoteEditorialGoods("cashback", "info", { title: "工行1元立减金，5号拉满", summary: "" }), "cashback");
  assert.equal(demoteEditorialGoods("takeout", "info", { title: "三家外卖平台会员横评", summary: "" }), "tech");
  // goods / coupon 维持原口径：没价格没促销的降成资讯
  assert.equal(demoteEditorialGoods("coupon", "info", { title: "聊聊最近的家电市场", summary: "" }), "tech");
});

import { extractPrice } from "../src/server/enrich/pricing.ts";
import { withPricePrefix } from "../src/server/collectors/xianbao.ts";

test("线报的到手价写进摘要后，只靠文字也能重新抽出价格（AI 审核等路径会重算）", () => {
  for (const [title, price] of [["空刻番茄肉酱意面6份 56.8元", 56.8], ["清洁抽纸52抽*3包 0.99元", 0.99], ["TCL自营空调 3199元", 3199]] as const) {
    assert.equal(extractPrice(title, "").price, null, "前提：标题本身抽不出价格");
    const got = extractPrice(title, withPricePrefix("原文说明", price));
    assert.equal(got.price, price);
    assert.equal(got.isFree, false);
  }
  assert.equal(withPricePrefix("原文", null), "原文");
  assert.equal(withPricePrefix("", 12.5), "12.5元到手");
});
