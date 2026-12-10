import type { Collector, RawItem } from "./types.ts";

/**
 * 线报酷（new.xianbao.fun）的公开推送流：聚合京东 / 淘宝 / 拼多多的好单线报、外卖团购，
 * 以及微博、豆瓣等社区的羊毛线报。不需要账号，一次返回最新 20 条。
 *
 * freebie-radar-plus 新增，是「大众羊毛」频道的第一个专门数据源。
 */
type Tip = {
  id: number;
  title: string;
  content?: string;
  content_html?: string;
  shijianchuo?: number;
  catename?: string;
  cate_names?: string[];
  subcate_names?: string[];
  price?: number;
  louzhu?: string;
  url?: string;
};

const ORIGIN = "https://new.xianbao.fun";

/** 来源自带的栏目名足够可靠时才给分类提示；其余交给关键词规则和 AI。 */
export function xianbaoCategoryHint(catename: string): string | null {
  if (/外卖|团购|到店|美食/.test(catename)) return "takeout";
  if (/银行|支付|信用卡|云闪付|立减金|返利/.test(catename)) return "cashback";
  if (/京东|淘宝|天猫|拼多多|抖音|好单/.test(catename)) return "coupon";
  return null;
}

function firstImage(html: string | undefined): string | null {
  const m = html?.match(/<img[^>]+src="(https?:\/\/[^"]+)"/i);
  return m?.[1]?.replace(/&amp;/g, "&") ?? null;
}

export function mapXianbaoTip(tip: Tip): RawItem | null {
  if (!tip || typeof tip.id !== "number" || typeof tip.title !== "string" || !tip.title.trim()) return null;
  const path = typeof tip.url === "string" && tip.url.startsWith("/") ? tip.url : null;
  if (!path) return null;
  const catename = tip.catename ?? "";
  const hint = xianbaoCategoryHint(catename);
  return {
    externalId: String(tip.id),
    url: ORIGIN + path,
    title: tip.title.trim(),
    summary: (tip.content ?? "").replace(/\s+/g, " ").trim().slice(0, 400) || null,
    author: tip.louzhu || null,
    publishedAt: tip.shijianchuo ? new Date(tip.shijianchuo * 1000).toISOString() : null,
    tags: [catename, ...(tip.cate_names ?? []), ...(tip.subcate_names ?? [])].map((x) => x.trim()).filter(Boolean).slice(0, 6),
    categoryHint: hint,
    // 好单线报都是带到手价的商品优惠；社区线报形态不定，不给提示
    kindHint: hint === "coupon" || hint === "takeout" ? "deal" : null,
    content: tip.content ?? null,
    imageUrl: firstImage(tip.content_html),
    price: typeof tip.price === "number" && tip.price > 0 ? tip.price : null,
    raw: { catename, price: tip.price ?? null },
  };
}

export const xianbaoCollector: Collector = {
  kind: "xianbao",
  label: "线报酷 · 电商与生活线报",
  defaults: { config: { limit: 20 } },
  async collect(ctx) {
    const limit = Math.min(Number(ctx.config.limit ?? 20), ctx.maxItems);
    const url = ORIGIN + "/plus/json/push.json";
    ctx.log("GET " + url);
    const res = await ctx.http.json<Tip[]>(url);
    if (res.status !== 200) throw new Error("线报酷 HTTP " + res.status);
    if (!Array.isArray(res.data)) throw new Error("线报酷返回的不是列表");
    const items = res.data.map(mapXianbaoTip).filter((x): x is RawItem => x !== null);
    ctx.log("parsed " + items.length + " tips");
    return { items: items.slice(0, limit), cursor: null };
  },
};
