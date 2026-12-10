import type { Collector, RawItem } from "./types.ts";

/**
 * 线报酷（new.xianbao.fun）官方公开接口，freebie-radar-plus 新增，是「大众羊毛」频道的数据源。
 *
 * 接口说明见 https://new.xianbao.fun/llms.txt 与 /api/v1/meta：公开只读、无需密钥，
 * 限流为每个接口 60 次/分钟/IP。这里每轮每个栏目只请求一次，采集间隔不低于 10 分钟。
 *
 *   xianbao       /api/v1/feed?cate=<栏目>   线报流：好单线报、微博线报（带到手价）、赚客吧（银行与支付活动）等
 *   xianbao-life  /api/v1/shenghuo           生活优惠：外卖红包、打车、酒店、连锁餐饮等长期活动
 */
const ORIGIN = "https://new.xianbao.fun";

type FeedItem = {
  id: number | string;
  title: string;
  content?: string | null;
  content_html?: string | null;
  url?: string | null;
  category?: { id?: number; name?: string } | null;
  price?: number | null;
  published_at?: number | null;
  author?: string | null;
};

type FeedResponse = { code: number; msg?: string; data?: { items?: FeedItem[] } };

type LifeOffer = {
  act_id: number | string;
  act_name: string;
  cate_name?: string | null;
  desc?: string | null;
  img?: string | null;
  start_date?: string | null;
  end_date?: string | null;
  h5?: string | null;
};

type LifeResponse = { code: number; msg?: string; data?: { items?: LifeOffer[] } };

/** 来源自带的栏目名足够可靠时才给分类提示；其余交给关键词规则和 AI。 */
export function xianbaoCategoryHint(catename: string): string | null {
  if (/外卖|团购|到店|美食|餐饮|闪购|券包|本地生活|打车|酒店|电影票/.test(catename)) return "takeout";
  if (/银行|支付|信用卡|云闪付|立减金|返利/.test(catename)) return "cashback";
  if (/京东|淘宝|天猫|拼多多|抖音|好单/.test(catename)) return "coupon";
  return null;
}

function firstImage(html: string | null | undefined): string | null {
  const m = html?.match(/<img[^>]+src="(https?:\/\/[^"]+)"/i);
  return m?.[1]?.replace(/&amp;/g, "&") ?? null;
}

function squash(text: string | null | undefined, max: number): string {
  return (text ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

/** 只收本站自己的文章地址，避免接口异常时把站外链接当成条目地址存进库 */
function ownUrl(url: string | null | undefined): string | null {
  if (typeof url !== "string") return null;
  if (url.startsWith("/")) return ORIGIN + url;
  return url.startsWith(ORIGIN + "/") ? url : null;
}

/**
 * 把来源给的到手价写进摘要开头（「56.8元到手 · …」）。
 * 条目入库后会被多条路径重算价格（AI 审核、补审、重分类、命令行），它们都只从标题和摘要的文字里抽价格；
 * 线报标题常见的「商品名 56.8元」不在抽取规则里，价格会在第一次 AI 审核后被清空。写进摘要后每条路径都能抽到。
 */
export function withPricePrefix(summary: string, price: number | null): string {
  if (price === null) return summary;
  const text = (Number.isInteger(price) ? String(price) : String(Number(price.toFixed(2)))) + "元到手";
  return summary ? text + " · " + summary : text;
}

export function mapXianbaoTip(tip: FeedItem): RawItem | null {
  if (!tip || (typeof tip.id !== "number" && typeof tip.id !== "string") || typeof tip.title !== "string" || !tip.title.trim()) return null;
  const url = ownUrl(tip.url);
  if (!url) return null;
  const catename = tip.category?.name ?? "";
  const hint = xianbaoCategoryHint(catename);
  const price = typeof tip.price === "number" && tip.price > 0 ? tip.price : null;
  return {
    externalId: String(tip.id),
    url,
    title: tip.title.trim(),
    summary: withPricePrefix(squash(tip.content, 380), price) || null,
    author: tip.author || null,
    publishedAt: typeof tip.published_at === "number" && tip.published_at > 0 ? new Date(tip.published_at * 1000).toISOString() : null,
    tags: catename.split("-").map((x) => x.trim()).filter(Boolean).slice(0, 6),
    categoryHint: hint,
    // 带栏目提示的都是有到手价的商品 / 团购线报；社区线报（赚客吧等）形态不定，不给提示
    kindHint: hint === "coupon" || hint === "takeout" ? "deal" : null,
    content: tip.content ?? null,
    imageUrl: firstImage(tip.content_html),
    price,
    raw: { catename, price: tip.price ?? null },
  };
}

export function mapXianbaoLifeOffer(offer: LifeOffer): RawItem | null {
  if (!offer || (typeof offer.act_id !== "number" && typeof offer.act_id !== "string") || typeof offer.act_name !== "string" || !offer.act_name.trim()) return null;
  if (typeof offer.h5 !== "string" || !/^https:\/\//.test(offer.h5)) return null;
  const cate = (offer.cate_name ?? "").trim();
  const end = offer.end_date && /^\d{4}-\d{2}-\d{2}$/.test(offer.end_date) ? new Date(offer.end_date + "T23:59:59+08:00") : null;
  return {
    externalId: "life-" + offer.act_id,
    url: offer.h5,
    title: offer.act_name.trim(),
    summary: [squash(offer.desc, 200), cate].filter(Boolean).join(" · ") || null,
    // 这些是长期活动：start_date 常是几年前，照搬会让条目一入库就「过期于近 7 天」，所以不填发布时间
    publishedAt: null,
    expiresAt: end && !Number.isNaN(end.getTime()) ? end.toISOString() : null,
    tags: [cate, "生活优惠"].filter(Boolean),
    categoryHint: "takeout",
    imageUrl: typeof offer.img === "string" && /^https?:\/\//.test(offer.img) ? offer.img : null,
    raw: { cate_name: cate, start_date: offer.start_date ?? null },
  };
}

const DEFAULT_CATES = ["haodan", "weibo"];

export const xianbaoCollector: Collector = {
  kind: "xianbao",
  label: "线报酷 · 线报流",
  defaults: { config: { cates: DEFAULT_CATES, limit: 30 } },
  async collect(ctx) {
    const raw = Array.isArray(ctx.config.cates) ? ctx.config.cates : DEFAULT_CATES;
    const cates = raw.filter((c): c is string => typeof c === "string" && /^[a-z0-9-]{1,40}$/.test(c)).slice(0, 6);
    if (!cates.length) throw new Error("线报酷：没有可用的栏目（config.cates）");
    const limit = Math.max(1, Math.min(Number(ctx.config.limit ?? 30) || 30, 50));
    const items: RawItem[] = [];
    const failed: string[] = [];
    for (const cate of cates) {
      const url = `${ORIGIN}/api/v1/feed?cate=${cate}&limit=${limit}&with_html=1`;
      ctx.log("GET " + url);
      try {
        const res = await ctx.http.json<FeedResponse>(url);
        if (res.status !== 200 || res.data?.code !== 0 || !Array.isArray(res.data.data?.items)) {
          failed.push(`${cate}: HTTP ${res.status}${res.data?.msg ? " " + res.data.msg : ""}`);
          continue;
        }
        const mapped = res.data.data.items.map(mapXianbaoTip).filter((x): x is RawItem => x !== null);
        ctx.log(`${cate}: ${mapped.length} tips`);
        items.push(...mapped);
      } catch (err) {
        failed.push(`${cate}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    if (!items.length && failed.length) throw new Error("线报酷全部栏目失败: " + failed.join("; "));
    return { items: items.slice(0, ctx.maxItems), cursor: null, degraded: failed.length ? failed.join("; ") : null };
  },
};

export const xianbaoLifeCollector: Collector = {
  kind: "xianbao-life",
  label: "线报酷 · 生活优惠（外卖 / 打车 / 酒店）",
  defaults: { config: { pageSize: 100 } },
  async collect(ctx) {
    const pageSize = Math.max(1, Math.min(Number(ctx.config.pageSize ?? 100) || 100, 100));
    const url = `${ORIGIN}/api/v1/shenghuo?page=1&pageSize=${pageSize}`;
    ctx.log("GET " + url);
    const res = await ctx.http.json<LifeResponse>(url);
    if (res.status !== 200 || res.data?.code !== 0 || !Array.isArray(res.data.data?.items)) {
      throw new Error("线报酷生活优惠 HTTP " + res.status + (res.data?.msg ? " " + res.data.msg : ""));
    }
    const items = res.data.data.items.map(mapXianbaoLifeOffer).filter((x): x is RawItem => x !== null);
    ctx.log("parsed " + items.length + " life offers");
    return { items: items.slice(0, ctx.maxItems), cursor: null };
  },
};
