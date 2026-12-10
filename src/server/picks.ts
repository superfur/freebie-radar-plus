/**
 * 每日选稿与发布（freebie-radar-plus 新增）。
 *
 * 用法：站点在本机运行，每天自动挑出候选 → 站长在「每日选稿」页勾选、改文案 →
 * 生成公众号排版稿（可直接复制）→ 一键发布到云服务器上的只读接口（见 publisher/），供公众号、群机器人等调用。
 *
 * 表用 CREATE TABLE IF NOT EXISTS 自建，不走 db.ts 的版本迁移：上游会继续加迁移版本号，占用它会在同步时撞车。
 */
import type { Hono } from "hono";
import { identityOf } from "./auth.ts";
import { config } from "./config.ts";
import { all, get, run } from "./db.ts";
import { CATEGORY_LABEL, KIND_LABEL } from "../shared/taxonomy.ts";

export type PickItem = {
  id: number;
  title: string;
  note: string;
  price: number | null;
  isFree: boolean;
  category: string;
  categoryLabel: string;
  kind: string;
  kindLabel: string;
  url: string;
  imageUrl: string | null;
  expiresAt: string | null;
  codes: string[];
  sourceId: string;
  score: number;
};

export type PickSection = { key: string; label: string; items: PickItem[] };

export type PicksDoc = { date: string; title: string; intro: string; outro: string; sections: PickSection[] };

export type PicksRendered = { html: string; markdown: string; text: string };

type SectionDef = { key: string; label: string; where: string };

/** 版块定义：顺序即稿件里的顺序 */
const SECTIONS: SectionDef[] = [
  { key: "freebie", label: "免费福利", where: "kind = 'freebie' AND category NOT IN ('goods','coupon','takeout','cashback','pan','course','lottery')" },
  { key: "coupon", label: "电商好价", where: "category IN ('coupon','goods') AND kind IN ('deal','freebie')" },
  { key: "takeout", label: "外卖到店", where: "category = 'takeout' AND kind IN ('deal','freebie','info')" },
  { key: "cashback", label: "支付返利", where: "category = 'cashback' AND kind IN ('deal','freebie','info')" },
];

const SECTION_LABEL = new Map(SECTIONS.map((s) => [s.key, s.label]));
const CANDIDATES_PER_SECTION = 12;
const DEFAULT_PICKED_PER_SECTION = 5;
const MAX_ITEMS_PER_SECTION = 40;
const WINDOW_HOURS = 36;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

let schemaReady = false;
function ensureSchema(): void {
  if (schemaReady) return;
  run(`CREATE TABLE IF NOT EXISTS plus_picks (
    date TEXT PRIMARY KEY,
    payload TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    published_at TEXT,
    publish_result TEXT
  )`);
  schemaReady = true;
}

/** 测试用：换库之后重新建表 */
export function resetPicksSchemaCache(): void {
  schemaReady = false;
}

/** 北京时间的「今天」 */
export function todayInBeijing(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

function beijingHour(now = new Date()): number {
  return Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Shanghai", hour: "2-digit", hour12: false }).format(now)) % 24;
}

export function isValidDate(value: unknown): value is string {
  if (typeof value !== "string" || !DATE_RE.test(value)) return false;
  const d = new Date(value + "T00:00:00Z");
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

type Row = {
  id: number;
  title: string;
  summary: string | null;
  category: string | null;
  kind: string | null;
  price: number | null;
  is_free: number;
  url: string;
  image_url: string | null;
  expires_at: string | null;
  codes: string | null;
  source_id: string;
  score: number;
  ai: string | null;
};

const ROW_COLUMNS = "id, title, summary, category, kind, price, is_free, url, image_url, expires_at, codes, source_id, score, ai";

function parseCodes(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const v: unknown = JSON.parse(raw);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, 6) : [];
  } catch {
    return [];
  }
}

function defaultNote(row: Row): string {
  let reason = "";
  if (row.ai) {
    try {
      const v = JSON.parse(row.ai) as { reason?: unknown };
      if (typeof v.reason === "string") reason = v.reason;
    } catch { /* 旧数据里的 ai 不一定是合法 JSON */ }
  }
  return (reason || (row.summary ?? "")).replace(/\s+/g, " ").trim().slice(0, 80);
}

function toItem(row: Row, overrides?: { title?: string; note?: string }): PickItem {
  const category = row.category ?? "other";
  const kind = row.kind ?? "info";
  return {
    id: row.id,
    title: (overrides?.title ?? row.title).trim().slice(0, 120),
    note: (overrides?.note ?? defaultNote(row)).trim().slice(0, 200),
    price: typeof row.price === "number" && row.price > 0 ? row.price : null,
    isFree: row.is_free === 1,
    category,
    categoryLabel: CATEGORY_LABEL[category] ?? category,
    kind,
    kindLabel: KIND_LABEL[kind] ?? kind,
    url: row.url,
    imageUrl: row.image_url && /^https?:\/\//.test(row.image_url) ? row.image_url : null,
    expiresAt: row.expires_at,
    codes: parseCodes(row.codes),
    sourceId: row.source_id,
    score: row.score,
  };
}

function defaultTitle(date: string): string {
  const [, m, d] = date.split("-");
  return `${Number(m)}月${Number(d)}日羊毛精选`;
}

const DEFAULT_INTRO = "今天值得看的福利和好价，线报有时效，看到合适的尽快下手。";
const DEFAULT_OUTRO = "价格和活动以商家页面为准，过期或失效属正常情况。";

/**
 * 自动挑候选：指定日期结束前 36 小时内入库、未过期、未被屏蔽、AI 没拒绝的条目，每个版块按分数取前 N 条。
 * 同一活动被多人重复发帖时（canonical_id 相同）只留一条。
 */
export function buildCandidates(date: string, perSection = CANDIDATES_PER_SECTION): PickSection[] {
  const end = new Date(date + "T23:59:59+08:00");
  const until = (date === todayInBeijing() ? new Date() : end).toISOString();
  const since = new Date(new Date(until).getTime() - WINDOW_HOURS * 3_600_000).toISOString();
  return SECTIONS.map((section) => {
    const rows = all<Row & { canonical_id: number | null }>(
      `SELECT ${ROW_COLUMNS}, canonical_id FROM items
       WHERE status = 'active' AND deleted_at IS NULL
         AND (ai_keep IS NULL OR ai_keep = 1)
         AND first_seen_at >= ? AND first_seen_at <= ?
         AND (expires_at IS NULL OR expires_at > ?)
         AND id NOT IN (SELECT item_id FROM blocked_items)
         AND ${section.where}
       ORDER BY (ai_keep IS NOT NULL) DESC, score DESC, id DESC
       LIMIT ?`,
      since, until, until, perSection * 4,
    );
    const seenGroups = new Set<number>();
    const seenTitles = new Set<string>();
    const items: PickItem[] = [];
    for (const row of rows) {
      const titleKey = row.title.replace(/[\s\p{P}\p{S}]/gu, "").slice(0, 14);
      if (row.canonical_id !== null && seenGroups.has(row.canonical_id)) continue;
      if (titleKey && seenTitles.has(titleKey)) continue;
      if (row.canonical_id !== null) seenGroups.add(row.canonical_id);
      if (titleKey) seenTitles.add(titleKey);
      items.push(toItem(row));
      if (items.length >= perSection) break;
    }
    return { key: section.key, label: section.label, items };
  });
}

export function defaultDoc(date: string): PicksDoc {
  return {
    date,
    title: defaultTitle(date),
    intro: DEFAULT_INTRO,
    outro: DEFAULT_OUTRO,
    sections: buildCandidates(date).map((s) => ({ ...s, items: s.items.slice(0, DEFAULT_PICKED_PER_SECTION) })),
  };
}

const text = (value: unknown, max: number, fallback = ""): string => (typeof value === "string" ? value.replace(/\r\n/g, "\n").trim().slice(0, max) : fallback);

/**
 * 校验并规范化前端提交的稿件。条目只认 id、标题和点评，价格/链接/图片一律从库里重新取，
 * 这样发布出去的链接和价格不会被页面上的脏数据带偏。
 */
export function normalizeDoc(date: string, input: unknown): { ok: true; doc: PicksDoc } | { ok: false; error: string } {
  if (!input || typeof input !== "object" || Array.isArray(input)) return { ok: false, error: "稿件格式不对" };
  const body = input as Record<string, unknown>;
  if (!Array.isArray(body.sections)) return { ok: false, error: "缺少版块 sections" };
  if (body.sections.length > 12) return { ok: false, error: "版块最多 12 个" };
  const sections: PickSection[] = [];
  const used = new Set<number>();
  for (const raw of body.sections) {
    if (!raw || typeof raw !== "object") return { ok: false, error: "版块格式不对" };
    const s = raw as Record<string, unknown>;
    const key = text(s.key, 40);
    if (!/^[a-z0-9-]{1,40}$/.test(key)) return { ok: false, error: "版块 key 只能是小写字母、数字和连字符" };
    if (!Array.isArray(s.items)) return { ok: false, error: `版块 ${key} 缺少条目列表` };
    if (s.items.length > MAX_ITEMS_PER_SECTION) return { ok: false, error: `版块 ${key} 条目超过 ${MAX_ITEMS_PER_SECTION} 条` };
    const items: PickItem[] = [];
    for (const rawItem of s.items) {
      const it = (rawItem ?? {}) as Record<string, unknown>;
      const id = Number(it.id);
      if (!Number.isSafeInteger(id) || id < 1) return { ok: false, error: "条目 id 无效" };
      if (used.has(id)) continue;
      const row = get<Row>(`SELECT ${ROW_COLUMNS} FROM items WHERE id = ? AND deleted_at IS NULL`, id);
      if (!row) continue; // 条目已被清理：静默丢掉，不让整份稿件保存失败
      used.add(id);
      const title = text(it.title, 120);
      items.push(toItem(row, { title: title || undefined, note: typeof it.note === "string" ? text(it.note, 200) : undefined }));
    }
    sections.push({ key, label: text(s.label, 20) || SECTION_LABEL.get(key) || key, items });
  }
  return {
    ok: true,
    doc: {
      date,
      title: text(body.title, 60) || defaultTitle(date),
      intro: text(body.intro, 400),
      outro: text(body.outro, 400),
      sections,
    },
  };
}

/* ------------------------------ 排版 ------------------------------ */

const esc = (value: string): string => value.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);

function priceLabel(item: PickItem): string {
  if (item.isFree) return "免费";
  if (item.price === null) return "";
  return "¥" + (Number.isInteger(item.price) ? String(item.price) : String(Number(item.price.toFixed(2))));
}

function expiryLabel(item: PickItem): string {
  if (!item.expiresAt) return "";
  const d = new Date(item.expiresAt);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", month: "numeric", day: "numeric" }).format(d) + " 截止";
}

/**
 * 三种排版：
 *   html      公众号编辑器能直接粘贴的富文本（全部内联样式，不依赖外部 CSS）
 *   markdown  给支持 Markdown 的渠道（企业微信机器人、飞书等）
 *   text      纯文本（微信群、QQ 群）
 * 公众号正文里的外链点不了，所以 html 里链接以文字形式给出，方便读者复制。
 */
export function renderDoc(doc: PicksDoc): PicksRendered {
  const sections = doc.sections.filter((s) => s.items.length);
  const html: string[] = [`<section style="font-size:15px;line-height:1.75;color:#333;">`];
  const md: string[] = [`# ${doc.title}`, ""];
  const txt: string[] = [doc.title, ""];
  if (doc.intro) {
    html.push(`<p style="margin:0 0 16px;color:#666;">${esc(doc.intro).replace(/\n/g, "<br>")}</p>`);
    md.push(doc.intro, "");
    txt.push(doc.intro, "");
  }
  for (const section of sections) {
    html.push(`<h2 style="margin:24px 0 12px;padding-left:10px;border-left:4px solid #07c160;font-size:17px;line-height:1.4;color:#111;">${esc(section.label)}</h2>`);
    md.push(`## ${section.label}`, "");
    txt.push(`【${section.label}】`);
    section.items.forEach((item, index) => {
      const price = priceLabel(item);
      const expiry = expiryLabel(item);
      const meta = [price, expiry].filter(Boolean).join(" · ");
      html.push(
        `<section style="margin:0 0 14px;padding:12px 14px;border:1px solid #eee;border-radius:8px;background:#fafafa;">` +
          `<p style="margin:0;font-weight:bold;color:#111;">${index + 1}. ${esc(item.title)}</p>` +
          (meta ? `<p style="margin:4px 0 0;color:#e64340;font-size:14px;">${esc(meta)}</p>` : "") +
          (item.note ? `<p style="margin:4px 0 0;color:#666;font-size:14px;">${esc(item.note)}</p>` : "") +
          (item.codes.length ? `<p style="margin:4px 0 0;font-size:14px;">兑换码：<span style="color:#b45309;font-family:Menlo,Consolas,monospace;">${item.codes.map(esc).join("　")}</span></p>` : "") +
          `<p style="margin:6px 0 0;color:#999;font-size:12px;word-break:break-all;">链接：${esc(item.url)}</p>` +
          `</section>`,
      );
      md.push(`${index + 1}. **${item.title}**${meta ? `（${meta}）` : ""}`);
      if (item.note) md.push(`   ${item.note}`);
      if (item.codes.length) md.push(`   兑换码：\`${item.codes.join("` `")}\``);
      md.push(`   ${item.url}`);
      txt.push(`${index + 1}. ${item.title}${meta ? `（${meta}）` : ""}`);
      if (item.note) txt.push(`   ${item.note}`);
      if (item.codes.length) txt.push(`   兑换码：${item.codes.join(" ")}`);
      txt.push(`   ${item.url}`);
    });
    md.push("");
    txt.push("");
  }
  if (doc.outro) {
    html.push(`<p style="margin:24px 0 0;color:#999;font-size:13px;">${esc(doc.outro).replace(/\n/g, "<br>")}</p>`);
    md.push(`> ${doc.outro.replace(/\n/g, "\n> ")}`);
    txt.push(doc.outro);
  }
  html.push(`</section>`);
  return { html: html.join(""), markdown: md.join("\n").trim() + "\n", text: txt.join("\n").trim() + "\n" };
}

/* ------------------------------ 存储 ------------------------------ */

type StoredRow = { payload: string; updated_at: string; published_at: string | null; publish_result: string | null };

export function loadPicks(date: string): { doc: PicksDoc | null; updatedAt: string | null; publishedAt: string | null; publishResult: string | null } {
  ensureSchema();
  const row = get<StoredRow>("SELECT payload, updated_at, published_at, publish_result FROM plus_picks WHERE date = ?", date);
  if (!row) return { doc: null, updatedAt: null, publishedAt: null, publishResult: null };
  let doc: PicksDoc | null = null;
  try {
    doc = JSON.parse(row.payload) as PicksDoc;
  } catch { /* 存坏了就当没存，页面会回到自动候选 */ }
  return { doc, updatedAt: row.updated_at, publishedAt: row.published_at, publishResult: row.publish_result };
}

export function savePicks(doc: PicksDoc): string {
  ensureSchema();
  const now = new Date().toISOString();
  run(
    "INSERT INTO plus_picks(date, payload, updated_at) VALUES(?,?,?) ON CONFLICT(date) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at",
    doc.date, JSON.stringify(doc), now,
  );
  return now;
}

/* ------------------------------ 发布 ------------------------------ */

export type PublishTarget = { url: string; token: string };

/** 发布目标：PLUS_PUBLISH_URL 是云服务器上 publisher 的地址（如 https://api.example.com 或 http://1.2.3.4:8790） */
export function publishTarget(env: NodeJS.ProcessEnv = process.env): PublishTarget | null {
  const url = (env.PLUS_PUBLISH_URL ?? "").trim().replace(/\/+$/, "");
  const token = (env.PLUS_PUBLISH_TOKEN ?? "").trim();
  if (!url || !token) return null;
  try {
    const u = new URL(url);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
  } catch {
    return null;
  }
  return { url, token };
}

export function publishPayload(doc: PicksDoc): Record<string, unknown> {
  const rendered = renderDoc(doc);
  const sections = doc.sections.filter((s) => s.items.length);
  return {
    date: doc.date,
    title: doc.title,
    intro: doc.intro,
    outro: doc.outro,
    count: sections.reduce((n, s) => n + s.items.length, 0),
    generatedAt: new Date().toISOString(),
    sections: sections.map((s) => ({
      key: s.key,
      label: s.label,
      // sourceId / score 是内部口径，不对外
      items: s.items.map(({ sourceId: _source, score: _score, ...item }) => item),
    })),
    ...rendered,
  };
}

export async function publishPicks(doc: PicksDoc, target: PublishTarget, fetchImpl: typeof fetch = fetch): Promise<{ ok: boolean; message: string }> {
  const payload = publishPayload(doc);
  if (!payload.count) return { ok: false, message: "稿件里没有条目，没有发布" };
  let message: string;
  let ok = false;
  try {
    const res = await fetchImpl(target.url + "/v1/publish", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + target.token },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(20_000),
    });
    const body = (await res.text()).slice(0, 300);
    ok = res.ok;
    message = res.ok ? `已发布 ${payload.count} 条` : `云服务器返回 ${res.status}：${body}`;
  } catch (err) {
    message = "连不上云服务器：" + (err instanceof Error ? err.message : String(err));
  }
  ensureSchema();
  const now = new Date().toISOString();
  // 没保存过的自动稿也落一份，方便之后回看当天发了什么
  run(
    "INSERT INTO plus_picks(date, payload, updated_at, published_at, publish_result) VALUES(?,?,?,?,?) " +
      "ON CONFLICT(date) DO UPDATE SET published_at = CASE WHEN ? = 1 THEN excluded.published_at ELSE plus_picks.published_at END, publish_result = excluded.publish_result",
    doc.date, JSON.stringify(doc), now, ok ? now : null, message, ok ? 1 : 0,
  );
  return { ok, message };
}

/** 定时自动发布：到点后当天还没发布过就发（有手动保存的稿用手动稿，否则用自动候选） */
export async function autoPublishTick(now = new Date(), env: NodeJS.ProcessEnv = process.env): Promise<string | null> {
  const hourRaw = (env.PLUS_PUBLISH_AUTO_HOUR ?? "").trim();
  if (!/^\d{1,2}$/.test(hourRaw) || Number(hourRaw) > 23) return null;
  const target = publishTarget(env);
  if (!target || beijingHour(now) < Number(hourRaw)) return null;
  const date = todayInBeijing(now);
  const stored = loadPicks(date);
  if (stored.publishedAt) return null;
  const result = await publishPicks(stored.doc ?? defaultDoc(date), target);
  return `[picks] 自动发布 ${date}：${result.message}`;
}

/* ------------------------------ 路由 ------------------------------ */

export function registerPicks(app: Hono): void {
  const guard = (c: Parameters<typeof identityOf>[0]) => (identityOf(c).isAdmin ? null : c.json({ error: "需要管理权限" }, 403));

  const view = (date: string) => {
    const stored = loadPicks(date);
    const candidates = buildCandidates(date);
    const doc = stored.doc ?? { ...defaultDoc(date), sections: candidates.map((s) => ({ ...s, items: s.items.slice(0, DEFAULT_PICKED_PER_SECTION) })) };
    const target = publishTarget();
    return {
      date,
      saved: Boolean(stored.doc),
      doc,
      candidates,
      rendered: renderDoc(doc),
      updatedAt: stored.updatedAt,
      publishedAt: stored.publishedAt,
      publishResult: stored.publishResult,
      publish: { configured: Boolean(target), host: target ? new URL(target.url).host : null, autoHour: (process.env.PLUS_PUBLISH_AUTO_HOUR ?? "").trim() || null },
    };
  };

  app.get("/api/plus/picks/:date", (c) => {
    const denied = guard(c);
    if (denied) return denied;
    const raw = c.req.param("date");
    const date = raw === "today" ? todayInBeijing() : raw;
    if (!isValidDate(date)) return c.json({ error: "日期格式应为 YYYY-MM-DD" }, 400);
    return c.json(view(date));
  });

  app.put("/api/plus/picks/:date", async (c) => {
    const denied = guard(c);
    if (denied) return denied;
    const date = c.req.param("date");
    if (!isValidDate(date)) return c.json({ error: "日期格式应为 YYYY-MM-DD" }, 400);
    const result = normalizeDoc(date, await c.req.json().catch(() => null));
    if (!result.ok) return c.json({ error: result.error }, 400);
    savePicks(result.doc);
    return c.json(view(date));
  });

  /** 丢掉手动稿，回到自动候选 */
  app.delete("/api/plus/picks/:date", (c) => {
    const denied = guard(c);
    if (denied) return denied;
    const date = c.req.param("date");
    if (!isValidDate(date)) return c.json({ error: "日期格式应为 YYYY-MM-DD" }, 400);
    ensureSchema();
    run("DELETE FROM plus_picks WHERE date = ? AND published_at IS NULL", date);
    return c.json(view(date));
  });

  app.post("/api/plus/picks/:date/publish", async (c) => {
    const denied = guard(c);
    if (denied) return denied;
    const date = c.req.param("date");
    if (!isValidDate(date)) return c.json({ error: "日期格式应为 YYYY-MM-DD" }, 400);
    const target = publishTarget();
    if (!target) return c.json({ error: "还没配置发布地址：在 .env 里设置 PLUS_PUBLISH_URL 和 PLUS_PUBLISH_TOKEN 后重启" }, 400);
    const stored = loadPicks(date);
    const result = await publishPicks(stored.doc ?? defaultDoc(date), target);
    return c.json({ ...view(date), ok: result.ok, message: result.message }, result.ok ? 200 : 502);
  });

  if (config.enableScheduler && process.env.NODE_ENV !== "test") {
    const timer = setInterval(() => {
      void autoPublishTick().then((line) => { if (line) console.log(line); }).catch((err) => console.warn("[picks] 自动发布出错", err));
    }, 5 * 60_000);
    timer.unref();
  }
}
