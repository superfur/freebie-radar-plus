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
