#!/usr/bin/env node
/**
 * freebie-radar-plus 发布接口（放在云服务器上跑）。
 *
 * 本机的站点每天把选好的稿件 POST 到这里，这里只负责存下来并对外提供只读接口，
 * 给公众号后台、群机器人、小程序等调用。不采集、不调 AI、没有数据库，只依赖 Node 自带模块。
 *
 *   node publisher/server.mjs            需要 Node 18 及以上
 *
 * 环境变量：
 *   PUBLISH_TOKEN   必填。本机发布时带的密钥（和本机 .env 的 PLUS_PUBLISH_TOKEN 一致）
 *   READ_TOKEN      选填。设了之后读取接口也要带密钥（Authorization: Bearer xxx 或 ?token=xxx）
 *   PORT            默认 8790
 *   HOST            默认 0.0.0.0
 *   DATA_DIR        默认 ./data（稿件按日期存成 JSON 文件）
 *   KEEP_DAYS       默认 180，超过的旧稿件在下次发布时清理
 *
 * 接口：
 *   POST /v1/publish              写入一天的稿件（需要 PUBLISH_TOKEN）
 *   GET  /v1/daily                最近的稿件列表（?limit=30）
 *   GET  /v1/daily/latest         最新一期；?format=html|markdown|text 直接返回对应排版
 *   GET  /v1/daily/2026-12-10     指定日期
 *   GET  /v1/items/latest         最新一期的条目平铺列表（?section=coupon 只看某个版块）
 *   GET  /health
 */
import { createServer as createHttpServer } from "node:http";
import { createHash, timingSafeEqual } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_BODY = 2 * 1024 * 1024;

function sameToken(given, expected) {
  if (typeof given !== "string" || !expected) return false;
  const a = createHash("sha256").update(given).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

function isValidDate(value) {
  if (typeof value !== "string" || !DATE_RE.test(value)) return false;
  const d = new Date(value + "T00:00:00Z");
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

const str = (value, max) => (typeof value === "string" ? value.slice(0, max) : "");

/** 只保留认识的字段并限制长度：这台服务器对外，别把任意内容原样存下来再吐出去 */
export function sanitizePayload(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return { error: "请求体必须是 JSON 对象" };
  if (!isValidDate(input.date)) return { error: "date 必须是 YYYY-MM-DD" };
  if (!Array.isArray(input.sections) || input.sections.length > 12) return { error: "sections 必须是数组，最多 12 个" };
  const sections = [];
  let count = 0;
  for (const s of input.sections) {
    if (!s || typeof s !== "object" || !/^[a-z0-9-]{1,40}$/.test(String(s.key ?? ""))) return { error: "版块 key 不合法" };
    if (!Array.isArray(s.items) || s.items.length > 60) return { error: "版块条目必须是数组，最多 60 条" };
    const items = [];
    for (const it of s.items) {
      if (!it || typeof it !== "object") continue;
      const url = str(it.url, 2000);
      if (!/^https?:\/\//i.test(url)) continue;
      const image = str(it.imageUrl, 2000);
      items.push({
        id: Number.isSafeInteger(it.id) ? it.id : null,
        title: str(it.title, 200),
        note: str(it.note, 400),
        price: typeof it.price === "number" && Number.isFinite(it.price) && it.price >= 0 ? it.price : null,
        isFree: it.isFree === true,
        category: str(it.category, 40),
        categoryLabel: str(it.categoryLabel, 40),
        kind: str(it.kind, 40),
        kindLabel: str(it.kindLabel, 40),
        url,
        imageUrl: /^https?:\/\//i.test(image) ? image : null,
        expiresAt: str(it.expiresAt, 40) || null,
        codes: Array.isArray(it.codes) ? it.codes.filter((c) => typeof c === "string").slice(0, 8).map((c) => c.slice(0, 80)) : [],
      });
    }
    count += items.length;
    sections.push({ key: s.key, label: str(s.label, 40), items });
  }
  if (!count) return { error: "稿件里没有条目" };
  return {
    value: {
      date: input.date,
      title: str(input.title, 120),
      intro: str(input.intro, 1000),
      outro: str(input.outro, 1000),
      count,
      generatedAt: str(input.generatedAt, 40) || null,
      publishedAt: new Date().toISOString(),
      sections,
      html: str(input.html, 400_000),
      markdown: str(input.markdown, 200_000),
      text: str(input.text, 200_000),
    },
  };
}

export function createServer(options = {}) {
  const publishToken = options.publishToken ?? process.env.PUBLISH_TOKEN ?? "";
  const readToken = options.readToken ?? process.env.READ_TOKEN ?? "";
  const dataDir = resolve(options.dataDir ?? process.env.DATA_DIR ?? "./data");
  const keepDays = Math.max(1, Number(options.keepDays ?? process.env.KEEP_DAYS ?? 180) || 180);
  const rateLimit = Math.max(1, Number(options.rateLimit ?? 120));
  if (!publishToken || publishToken.length < 16) throw new Error("PUBLISH_TOKEN 未设置或太短（至少 16 个字符）");
  const dailyDir = join(dataDir, "daily");
  mkdirSync(dailyDir, { recursive: true });

  const listDates = () =>
    readdirSync(dailyDir).filter((f) => f.endsWith(".json") && isValidDate(f.slice(0, -5))).map((f) => f.slice(0, -5)).sort().reverse();

  const readDay = (date) => {
    try {
      return JSON.parse(readFileSync(join(dailyDir, date + ".json"), "utf8"));
    } catch {
      return null;
    }
  };

  const prune = () => {
    const cutoff = new Date(Date.now() - keepDays * 86_400_000).toISOString().slice(0, 10);
    for (const date of listDates()) if (date < cutoff) try { unlinkSync(join(dailyDir, date + ".json")); } catch { /* 清不掉就留着 */ }
  };

  // 每个 IP 每分钟的请求上限，挡一下误用和简单的刷接口
  const hits = new Map();
  const limited = (ip) => {
    const now = Date.now();
    if (hits.size > 5000) hits.clear();
    const entry = hits.get(ip);
    if (!entry || entry.until < now) {
      hits.set(ip, { count: 1, until: now + 60_000 });
      return false;
    }
    entry.count += 1;
    return entry.count > rateLimit;
  };

  const send = (res, status, body, type = "application/json; charset=utf-8", extra = {}) => {
    const data = typeof body === "string" ? body : JSON.stringify(body);
    res.writeHead(status, {
      "Content-Type": type,
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
      "X-Content-Type-Options": "nosniff",
      ...extra,
    });
    res.end(data);
  };

  const bearer = (req) => {
    const header = req.headers.authorization ?? "";
    return header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  };

  const formatted = (res, day, format) => {
    if (!format || format === "json") return send(res, 200, day, undefined, { "Cache-Control": "public, max-age=60" });
    if (format === "html") return send(res, 200, day.html ?? "", "text/html; charset=utf-8", { "Content-Security-Policy": "default-src 'none'; img-src https: http:; style-src 'unsafe-inline'" });
    if (format === "markdown") return send(res, 200, day.markdown ?? "", "text/markdown; charset=utf-8");
    if (format === "text") return send(res, 200, day.text ?? "", "text/plain; charset=utf-8");
    return send(res, 400, { error: "format 只能是 json / html / markdown / text" });
  };

  return createHttpServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    const path = url.pathname.replace(/\/+$/, "") || "/";
    const ip = req.socket.remoteAddress ?? "unknown";
    if (req.method === "OPTIONS") return send(res, 204, "");
    if (path === "/health") return send(res, 200, { ok: true, latest: listDates()[0] ?? null });
    if (limited(ip)) return send(res, 429, { error: "请求太频繁，请稍后再试" }, undefined, { "Retry-After": "60" });

    if (path === "/v1/publish") {
      if (req.method !== "POST") return send(res, 405, { error: "只支持 POST" });
      if (!sameToken(bearer(req), publishToken)) return send(res, 401, { error: "发布密钥不对" });
      const chunks = [];
      let size = 0;
      let aborted = false;
      req.on("data", (chunk) => {
        size += chunk.length;
        if (size > MAX_BODY) {
          aborted = true;
          send(res, 413, { error: "请求体超过 2 MB" });
          req.destroy();
          return;
        }
        chunks.push(chunk);
      });
      req.on("end", () => {
        if (aborted) return;
        let parsed;
        try {
          parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        } catch {
          return send(res, 400, { error: "请求体不是合法 JSON" });
        }
        const result = sanitizePayload(parsed);
        if (result.error) return send(res, 400, { error: result.error });
        const file = join(dailyDir, result.value.date + ".json");
        // 先写临时文件再改名：读接口永远拿不到写了一半的文件
        writeFileSync(file + ".tmp", JSON.stringify(result.value));
        renameSync(file + ".tmp", file);
        prune();
        send(res, 200, { ok: true, date: result.value.date, count: result.value.count });
      });
      return;
    }

    if (req.method !== "GET" && req.method !== "HEAD") return send(res, 405, { error: "只支持 GET" });
    if (readToken && !sameToken(bearer(req) || url.searchParams.get("token") || "", readToken)) return send(res, 401, { error: "需要读取密钥" });

    if (path === "/v1/daily") {
      const limit = Math.min(Math.max(Number(url.searchParams.get("limit") ?? 30) || 30, 1), 200);
      const items = listDates().slice(0, limit).map((date) => {
        const day = readDay(date);
        return { date, title: day?.title ?? "", count: day?.count ?? 0, publishedAt: day?.publishedAt ?? null };
      });
      return send(res, 200, { items }, undefined, { "Cache-Control": "public, max-age=60" });
    }

    const daily = path.match(/^\/v1\/daily\/([^/]+)$/);
    if (daily) {
      const date = daily[1] === "latest" ? listDates()[0] : daily[1];
      if (!date || !isValidDate(date)) return send(res, 404, { error: "没有这一期" });
      const day = readDay(date);
      if (!day) return send(res, 404, { error: "没有这一期" });
      return formatted(res, day, url.searchParams.get("format"));
    }

    if (path === "/v1/items/latest") {
      const date = listDates()[0];
      const day = date ? readDay(date) : null;
      if (!day) return send(res, 404, { error: "还没有发布过内容" });
      const section = url.searchParams.get("section");
      const items = (day.sections ?? [])
        .filter((s) => !section || s.key === section)
        .flatMap((s) => (s.items ?? []).map((item) => ({ ...item, section: s.key, sectionLabel: s.label })));
      return send(res, 200, { date, title: day.title, items }, undefined, { "Cache-Control": "public, max-age=60" });
    }

    return send(res, 404, { error: "没有这个接口" });
  });
}

// 直接运行（而不是被测试 import）时才监听端口
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT ?? 8790) || 8790;
  const host = process.env.HOST ?? "0.0.0.0";
  createServer().listen(port, host, () => {
    console.log(`[publisher] listening on http://${host}:${port}  data=${resolve(process.env.DATA_DIR ?? "./data")}  read=${process.env.READ_TOKEN ? "token" : "public"}`);
  });
}
