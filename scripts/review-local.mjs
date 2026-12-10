#!/usr/bin/env node
// 本机定时任务审核用的小工具（freebie-radar-plus）：从站点取一批待审条目，或把判定写回去。
// 给 Claude 桌面应用里的定时任务用（见 docs/local-ai.md），做法参考 septem.me 的 deep-mcp.mjs：
// 会话只运行这一个脚本，脚本只能做这两件事。
//
//   node scripts/review-local.mjs status                       现在有没有活、站长选的审核模型、还剩多少条
//   node scripts/review-local.mjs pending [条数，默认 40，最多 60]
//   node scripts/review-local.mjs save <判定文件.json>
//
// 判定文件是一个 JSON 对象：{ "model": "你的模型 ID", "verdicts": [ { "id": 123, "keep": true, "kind": "deal",
//   "category": "coupon", "obtain": "paid", "quality": 3, "reason": "不超过 20 字" }, ... ] }，一次最多 100 条。
// 成功时把站点返回的 JSON 打印出来；失败时退出码非 0，原因在 stderr。
//
// 配置读 ~/.config/freebie-radar/review.env（scripts/start-local.ps1 会生成）：
//   RADAR_URL=http://127.0.0.1:8788
//   RADAR_REVIEW_TOKEN=和站点 .env 里的 PLUS_REVIEW_TOKEN 一致
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const fail = (msg) => {
  console.error(`review-local: ${msg}`);
  process.exit(1);
};

const [command, arg] = process.argv.slice(2);
if (command !== "status" && command !== "pending" && command !== "save") fail("用法：node scripts/review-local.mjs status | pending [条数] | save <判定文件.json>");

const envFile = process.env.RADAR_REVIEW_ENV || path.join(os.homedir(), ".config", "freebie-radar", "review.env");
let conf = {};
try {
  conf = Object.fromEntries(
    fs.readFileSync(envFile, "utf8").replace(/^﻿/, "").split(/\r?\n/)
      .map((l) => /^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/.exec(l)).filter(Boolean)
      .map((m) => [m[1], m[2].replace(/^(['"])(.*)\1$/, "$2")]),
  );
} catch {
  fail(`读不到配置文件 ${envFile}（要有 RADAR_URL 和 RADAR_REVIEW_TOKEN 两行，见 docs/local-ai.md）`);
}
const base = (conf.RADAR_URL ?? "").replace(/\/+$/, "");
const token = conf.RADAR_REVIEW_TOKEN ?? "";
if (!base || !token) fail(`${envFile} 里要有 RADAR_URL 和 RADAR_REVIEW_TOKEN`);
// 口令是明文带在请求里的：只允许发给本机，或者走 https
if (!/^https:\/\//.test(base) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(base)) fail("RADAR_URL 必须是 https，或本机的 http://127.0.0.1:端口");

let url = `${base}/api/plus/review/pending`;
const init = { headers: { accept: "application/json", authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(60_000) };
if (command === "status") {
  url = `${base}/api/plus/review/status`;
} else if (command === "pending") {
  const limit = arg === undefined ? 40 : Number(arg);
  if (!Number.isInteger(limit) || limit < 1 || limit > 60) fail("条数要是 1 到 60 的整数");
  url += `?limit=${limit}`;
} else {
  if (!arg) fail("save 需要一个判定文件");
  let body;
  try {
    body = JSON.parse(fs.readFileSync(arg, "utf8").replace(/^﻿/, ""));
  } catch (err) {
    fail(`判定文件 ${arg} 读不了或不是合法的 JSON：${err.message}`);
  }
  if (!body || typeof body !== "object" || !Array.isArray(body.verdicts)) fail("判定文件要是一个带 verdicts 数组的 JSON 对象");
  url = `${base}/api/plus/review/save`;
  init.method = "POST";
  init.headers["content-type"] = "application/json";
  init.body = JSON.stringify({ model: body.model, verdicts: body.verdicts });
}

let res;
try {
  res = await fetch(url, init);
} catch (err) {
  fail(`连不上 ${new URL(base).host}：${err.cause?.code ?? err.message}（站点的 Docker 容器开着吗？）`);
}
const text = await res.text();
if (res.status === 401) fail("审核口令不对（401）：review.env 里的 RADAR_REVIEW_TOKEN 要和站点 .env 的 PLUS_REVIEW_TOKEN 一致");
if (!res.ok) fail(`HTTP ${res.status} ${text.slice(0, 300)}`);
process.stdout.write(text + "\n");
