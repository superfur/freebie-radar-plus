/**
 * SEO 前台（freebie-radar-plus 新增）：给搜索引擎看的服务端渲染页面。
 *
 * 主界面是单页应用（hash 路由），搜索引擎抓不到内容。这里提供一组不依赖 JS 的静态 HTML：
 *   /deals            大众羊毛最新（?page=N 翻页）
 *   /deals/<分类>     电商好价 / 外卖到店 / 支付返利 / 实物优惠
 *   /freebies         真福利精选
 *   /item/<id>        条目详情（带结构化数据）
 *   /sitemap.xml  /robots.txt
 *
 * 数据一律通过站内公开接口以「未登录访客」身份读取（app.request），所以可见性口径——
 * 登录墙、访客隐藏分类、屏蔽词、AI 拒绝——与网页和 RSS 完全一致，这里不另写一套。
 */
import type { Context, Hono } from "hono";
import { config } from "./config.ts";
import { get } from "./db.ts";
import { CATEGORY_DESC, CATEGORY_LABEL, KIND_LABEL, OBTAIN_LABEL, isCategory } from "../shared/taxonomy.ts";

const SITE_NAME = "资源雷达";
const PAGE_SIZE = 40;
const MAX_PAGE = 25;
const LIST_TTL_MS = 60_000;
const ITEM_TTL_MS = 300_000;
const SITEMAP_TTL_MS = 600_000;
const CACHE_MAX = 500;

type SeoItem = {
  id: number;
  url: string;
  title: string;
  summary?: string | null;
  category?: string | null;
  kind?: string | null;
  obtain?: string | null;
  price?: number | null;
  is_free?: number | boolean | null;
  image_url?: string | null;
  codes?: string[] | null;
  expires_at?: string | null;
  published_at?: string | null;
  first_seen_at?: string | null;
  status?: string | null;
  ai?: { keep?: boolean; reason?: string } | null;
};

type ListPage = { key: string; path: string; title: string; description: string; query: Record<string, string> };

const CONSUMER_PAGES = ["coupon", "takeout", "cashback", "goods"] as const;

export const SEO_LIST_PAGES: ListPage[] = [
  {
    key: "deals",
    path: "/deals",
    title: "大众羊毛：电商好价、外卖红包、支付立减金",
    description: "实时汇总京东、淘宝、拼多多的好价线报，外卖与到店红包，银行和支付平台的立减金活动。",
    query: { preset: "mass" },
  },
  ...CONSUMER_PAGES.map((cat) => ({
    key: cat,
    path: "/deals/" + cat,
    title: CATEGORY_LABEL[cat] + "线报",
    description: CATEGORY_DESC[cat],
    query: { preset: "mass", category: cat },
  })),
  {
    key: "freebies",
    path: "/freebies",
    title: "真福利精选：免费额度、兑换码、限免",
    description: "经过筛选的可领取福利：AI 额度、软件限免、游戏喜加一、云服务试用等。",
    query: { preset: "verified" },
  },
];

/* ------------------------------ 小工具 ------------------------------ */

export function escapeHtml(value: unknown): string {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);
}

/** 只放行 http(s) 地址，其余（javascript: 等）一律丢弃 */
export function safeHttpUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    const u = new URL(value);
    return u.protocol === "http:" || u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
}

/** JSON-LD 放在 <script> 里：把 < 转义掉，防止内容里的 </script> 提前闭合标签 */
function jsonLd(data: unknown): string {
  return `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, "\\u003c")}</script>`;
}

function baseUrl(c: Context): string {
  const configured = config.publicBaseUrl?.replace(/\/+$/, "");
  if (configured) return configured;
  return new URL(c.req.url).origin;
}

function priceText(item: SeoItem): string | null {
  if (item.is_free === true || item.is_free === 1) return "免费";
  if (typeof item.price === "number" && item.price > 0) return "¥" + (Number.isInteger(item.price) ? String(item.price) : item.price.toFixed(2));
  return null;
}

function dateText(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).format(d);
}

function indexable(item: SeoItem): boolean {
  return (item.status ?? "active") === "active" && item.ai?.keep !== false;
}

const cache = new Map<string, { until: number; value: unknown }>();

async function cached<T>(key: string, ttl: number, load: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && hit.until > Date.now()) return hit.value as T;
  const value = await load();
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value as string);
  cache.set(key, { until: Date.now() + ttl, value });
  return value;
}

/** 测试用：清空页面缓存 */
export function clearSeoCache(): void {
  cache.clear();
}

/* ------------------------------ 页面骨架 ------------------------------ */

const STYLE = `
:root{--bg:#fff;--fg:#171717;--muted:#737373;--border:#e5e5e5;--card:#fff;--accent:#f5f5f5;--deal:#15803d;--code:#b45309}
@media (prefers-color-scheme:dark){:root{--bg:#0a0a0a;--fg:#fafafa;--muted:#a3a3a3;--border:#262626;--card:#171717;--accent:#262626;--deal:#4ade80;--code:#fbbf24}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:14px/1.6 ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,"PingFang SC","Microsoft YaHei",sans-serif}
a{color:inherit}header,main,footer{max-width:880px;margin:0 auto;padding:0 16px}
header{display:flex;align-items:center;justify-content:space-between;gap:12px;height:56px;border-bottom:1px solid var(--border)}
header a{text-decoration:none;font-weight:600}nav{display:flex;flex-wrap:wrap;gap:8px;margin:16px 0}
nav a{padding:4px 12px;border:1px solid var(--border);border-radius:999px;text-decoration:none;font-size:13px}nav a[aria-current]{background:var(--fg);color:var(--bg);border-color:var(--fg)}
h1{font-size:24px;line-height:1.3;margin:24px 0 8px;letter-spacing:-.01em}.lead{color:var(--muted);margin:0 0 8px}
ul.list{list-style:none;margin:0;padding:0;border:1px solid var(--border);border-radius:10px;overflow:hidden}
ul.list li{padding:12px 16px;border-top:1px solid var(--border)}ul.list li:first-child{border-top:0}
ul.list a{text-decoration:none;font-weight:500}ul.list a:hover{text-decoration:underline}
.meta{color:var(--muted);font-size:12px;margin-top:2px}.badge{display:inline-block;padding:0 8px;border-radius:6px;background:var(--accent);font-size:12px;margin-right:6px}
.price{color:var(--deal);font-weight:600}.code{font-family:ui-monospace,Menlo,Consolas,monospace;color:var(--code)}
.pager{display:flex;justify-content:space-between;margin:16px 0}.btn{display:inline-block;padding:8px 16px;border-radius:8px;background:var(--fg);color:var(--bg);text-decoration:none;font-weight:500}
.card{border:1px solid var(--border);border-radius:10px;padding:16px;margin:16px 0;background:var(--card)}img.cover{max-width:100%;max-height:320px;border-radius:10px;border:1px solid var(--border)}
dl{display:grid;grid-template-columns:auto 1fr;gap:4px 16px;margin:0}dt{color:var(--muted)}dd{margin:0}
footer{color:var(--muted);font-size:12px;border-top:1px solid var(--border);margin-top:32px;padding-top:16px;padding-bottom:32px}
`.replace(/\n/g, "");

function layout(opts: { title: string; description: string; canonical: string; body: string; head?: string; noindex?: boolean; current?: string }): string {
  const nav = SEO_LIST_PAGES.map((p) => `<a href="${p.path}"${p.key === opts.current ? ' aria-current="page"' : ""}>${escapeHtml(p.key === "deals" ? "全部羊毛" : p.key === "freebies" ? "真福利" : CATEGORY_LABEL[p.key])}</a>`).join("");
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(opts.title)} - ${SITE_NAME}</title><meta name="description" content="${escapeHtml(opts.description.slice(0, 160))}">
<link rel="canonical" href="${escapeHtml(opts.canonical)}">${opts.noindex ? '<meta name="robots" content="noindex">' : ""}
<meta property="og:title" content="${escapeHtml(opts.title)}"><meta property="og:description" content="${escapeHtml(opts.description.slice(0, 160))}"><meta property="og:site_name" content="${SITE_NAME}"><meta property="og:url" content="${escapeHtml(opts.canonical)}">
<link rel="icon" type="image/svg+xml" href="/favicon.svg"><link rel="alternate" type="application/rss+xml" title="${SITE_NAME} RSS" href="/rss.xml"><style>${STYLE}</style>${opts.head ?? ""}</head>
<body><header><a href="/deals">${SITE_NAME}</a><a class="btn" href="/">打开完整版</a></header><main><nav aria-label="栏目">${nav}</nav>${opts.body}</main>
<footer>本站仅聚合公开渠道的优惠信息标题与原始链接，价格与活动以原页面为准，过期或失效请以商家为准。</footer></body></html>`;
}

function itemRow(item: SeoItem): string {
  const price = priceText(item);
  const cat = item.category && CATEGORY_LABEL[item.category] ? `<span class="badge">${escapeHtml(CATEGORY_LABEL[item.category])}</span>` : "";
  const when = dateText(item.published_at ?? item.first_seen_at);
  return `<li><a href="/item/${item.id}">${escapeHtml(item.title)}</a><div class="meta">${cat}${price ? `<span class="price">${escapeHtml(price)}</span> · ` : ""}${escapeHtml(when)}</div></li>`;
}

/* ------------------------------ 路由 ------------------------------ */

export function registerSeo(app: Hono): void {
  /** 以未登录访客身份读站内公开接口 */
  const api = async <T>(path: string): Promise<{ status: number; data: T | null }> => {
    const res = await app.request(path, { headers: { accept: "application/json" } });
    if (!res.ok) return { status: res.status, data: null };
    return { status: res.status, data: (await res.json()) as T };
  };

  const html = (c: Context, body: string, status: 200 | 404 | 503 = 200, maxAge = 60) => {
    c.header("Content-Type", "text/html; charset=utf-8");
    c.header("Cache-Control", status === 200 ? `public, max-age=${maxAge}` : "no-store");
    return c.body(body, status);
  };

  const notFound = (c: Context) =>
    html(c, layout({ title: "页面不存在", description: "这个页面不存在或已下线。", canonical: baseUrl(c) + "/deals", noindex: true, body: `<h1>页面不存在</h1><p class="lead">这条内容可能已经下线。</p><p><a class="btn" href="/deals">看看最新羊毛</a></p>` }), 404);

  const renderList = async (c: Context, page: ListPage) => {
    const pageNo = Math.floor(Number(c.req.query("page") ?? 1));
    if (!Number.isFinite(pageNo) || pageNo < 1 || pageNo > MAX_PAGE) return notFound(c);
    const params = new URLSearchParams({ ...page.query, sort: "newest", limit: String(PAGE_SIZE), offset: String((pageNo - 1) * PAGE_SIZE) });
    const result = await cached(`list:${page.key}:${pageNo}`, LIST_TTL_MS, () => api<{ total?: number; items: SeoItem[] }>("/api/items?" + params.toString()));
    // 登录墙开启时公开接口返回 401：站长明确不想公开内容，SEO 页面也不出
    if (result.status === 401) return notFound(c);
    if (!result.data) return html(c, layout({ title: page.title, description: page.description, canonical: baseUrl(c) + page.path, noindex: true, body: `<h1>${escapeHtml(page.title)}</h1><p class="lead">内容暂时取不到，请稍后再试。</p>` }), 503);
    const items = result.data.items.filter(indexable);
    const total = result.data.total ?? items.length;
    if (pageNo > 1 && !items.length) return notFound(c);
    const base = baseUrl(c);
    const canonical = base + page.path + (pageNo > 1 ? `?page=${pageNo}` : "");
    const hasNext = pageNo < MAX_PAGE && pageNo * PAGE_SIZE < total;
    const pager = `<div class="pager">${pageNo > 1 ? `<a href="${page.path}${pageNo > 2 ? `?page=${pageNo - 1}` : ""}" rel="prev">← 上一页</a>` : "<span></span>"}${hasNext ? `<a href="${page.path}?page=${pageNo + 1}" rel="next">下一页 →</a>` : "<span></span>"}</div>`;
    const ld = jsonLd({
      "@context": "https://schema.org",
      "@type": "ItemList",
      name: page.title,
      itemListElement: items.map((it, i) => ({ "@type": "ListItem", position: (pageNo - 1) * PAGE_SIZE + i + 1, url: `${base}/item/${it.id}`, name: it.title })),
    });
    const body = `<h1>${escapeHtml(page.title)}${pageNo > 1 ? `（第 ${pageNo} 页）` : ""}</h1><p class="lead">${escapeHtml(page.description)}</p>${items.length ? `<ul class="list">${items.map(itemRow).join("")}</ul>${pager}` : `<p class="lead">暂时没有内容。</p>`}`;
    return html(c, layout({ title: page.title + (pageNo > 1 ? ` 第 ${pageNo} 页` : ""), description: page.description, canonical, body, head: ld, current: page.key, noindex: !items.length }));
  };

  for (const page of SEO_LIST_PAGES) app.get(page.path, (c) => renderList(c, page));

  app.get("/item/:id", async (c) => {
    const raw = c.req.param("id");
    if (!/^\d{1,12}$/.test(raw) || Number(raw) < 1) return notFound(c);
    const result = await cached(`item:${raw}`, ITEM_TTL_MS, () => api<SeoItem>("/api/items/" + raw));
    const item = result.data;
    if (!item || !indexable(item)) return notFound(c);
    // 详情接口不带「AI 是否保留」这一列（管理员可以单条覆盖它），这里直接查一次：被拒绝的条目不出页面
    const verdict = get<{ ai_keep: number | null }>("SELECT ai_keep FROM items WHERE id = ?", item.id);
    if (!verdict || verdict.ai_keep === 0) return notFound(c);
    const base = baseUrl(c);
    const canonical = `${base}/item/${item.id}`;
    const target = safeHttpUrl(item.url);
    const image = safeHttpUrl(item.image_url);
    const price = priceText(item);
    const category = item.category && isCategory(item.category) ? item.category : null;
    const expired = Boolean(item.expires_at && new Date(item.expires_at).getTime() < Date.now());
    const description = (item.summary || item.ai?.reason || item.title).replace(/\s+/g, " ").trim();
    const listPage = SEO_LIST_PAGES.find((p) => p.key === category);
    const published = item.published_at ?? item.first_seen_at ?? null;
    const numericPrice = typeof item.price === "number" && item.price > 0 ? item.price : item.is_free === true || item.is_free === 1 ? 0 : null;
    const ld = jsonLd(
      numericPrice !== null && target
        ? {
            "@context": "https://schema.org",
            "@type": "Product",
            name: item.title,
            description: description.slice(0, 300),
            ...(image ? { image } : {}),
            offers: {
              "@type": "Offer",
              price: numericPrice,
              priceCurrency: "CNY",
              url: target,
              availability: expired ? "https://schema.org/Discontinued" : "https://schema.org/InStock",
              ...(item.expires_at ? { priceValidUntil: item.expires_at.slice(0, 10) } : {}),
            },
          }
        : {
            "@context": "https://schema.org",
            "@type": "Article",
            headline: item.title.slice(0, 110),
            description: description.slice(0, 300),
            mainEntityOfPage: canonical,
            ...(image ? { image } : {}),
            ...(published ? { datePublished: published } : {}),
          },
    );
    const rows = [
      category ? `<dt>分类</dt><dd>${listPage ? `<a href="${listPage.path}">${escapeHtml(CATEGORY_LABEL[category])}</a>` : escapeHtml(CATEGORY_LABEL[category])}</dd>` : "",
      item.kind && KIND_LABEL[item.kind] ? `<dt>类型</dt><dd>${escapeHtml(KIND_LABEL[item.kind])}</dd>` : "",
      price ? `<dt>价格</dt><dd class="price">${escapeHtml(price)}</dd>` : "",
      item.obtain && OBTAIN_LABEL[item.obtain] ? `<dt>获取方式</dt><dd>${escapeHtml(OBTAIN_LABEL[item.obtain])}</dd>` : "",
      published ? `<dt>发布时间</dt><dd><time datetime="${escapeHtml(published)}">${escapeHtml(dateText(published))}</time></dd>` : "",
      item.expires_at ? `<dt>截止时间</dt><dd>${escapeHtml(dateText(item.expires_at))}${expired ? "（已过期）" : ""}</dd>` : "",
      Array.isArray(item.codes) && item.codes.length ? `<dt>兑换码</dt><dd class="code">${item.codes.slice(0, 8).map(escapeHtml).join("　")}</dd>` : "",
    ].join("");
    const body = `<h1>${escapeHtml(item.title)}</h1>${image ? `<p><img class="cover" src="${escapeHtml(image)}" alt="${escapeHtml(item.title)}" loading="lazy" referrerpolicy="no-referrer"></p>` : ""}
${item.summary ? `<p>${escapeHtml(item.summary)}</p>` : ""}${item.ai?.reason ? `<p class="lead">一句话：${escapeHtml(item.ai.reason)}</p>` : ""}
<div class="card"><dl>${rows}</dl></div>${target ? `<p><a class="btn" href="${escapeHtml(target)}" target="_blank" rel="nofollow sponsored noopener noreferrer">${expired ? "查看原页面" : "去原页面领取 / 购买"}</a></p>` : ""}
<p class="meta">价格和活动以原页面为准，线报有时效，失效请以商家为准。</p>`;
    return html(c, layout({ title: item.title, description, canonical, body, head: ld, current: category ?? undefined, noindex: expired }), 200, 300);
  });

  app.get("/robots.txt", (c) => {
    c.header("Content-Type", "text/plain; charset=utf-8");
    c.header("Cache-Control", "public, max-age=3600");
    return c.body(`User-agent: *\nAllow: /deals\nAllow: /freebies\nAllow: /item/\nDisallow: /api/\n\nSitemap: ${baseUrl(c)}/sitemap.xml\n`);
  });

  app.get("/sitemap.xml", async (c) => {
    const base = baseUrl(c);
    const entries = await cached("sitemap", SITEMAP_TTL_MS, async () => {
      const seen = new Map<number, string>();
      for (const preset of ["mass", "verified"]) {
        for (let offset = 0; offset < 600; offset += 200) {
          const res = await api<{ items: SeoItem[] }>(`/api/items?preset=${preset}&sort=newest&limit=200&offset=${offset}`);
          if (!res.data?.items.length) break;
          for (const it of res.data.items) if (indexable(it) && !seen.has(it.id)) seen.set(it.id, (it.published_at ?? it.first_seen_at ?? "").slice(0, 10));
          if (res.data.items.length < 200) break;
        }
      }
      return [...seen.entries()];
    });
    const urls = [
      ...SEO_LIST_PAGES.map((p) => `<url><loc>${escapeHtml(base + p.path)}</loc><changefreq>hourly</changefreq></url>`),
      ...entries.map(([id, day]) => `<url><loc>${escapeHtml(`${base}/item/${id}`)}</loc>${/^\d{4}-\d{2}-\d{2}$/.test(day) ? `<lastmod>${day}</lastmod>` : ""}</url>`),
    ];
    c.header("Content-Type", "application/xml; charset=utf-8");
    c.header("Cache-Control", "public, max-age=600");
    return c.body(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.join("")}</urlset>`);
  });
}
