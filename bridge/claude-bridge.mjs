#!/usr/bin/env node
/**
 * 本机 Claude Code 桥接（freebie-radar-plus 新增，跑在宿主机上，不在容器里）。
 *
 * 站点在 Docker 里，调不到宿主机的 `claude` 命令。这个小程序在本机开一个端口，
 * 把站点发来的审核请求转给本机已登录的 Claude Code（`claude -p`），再把回答送回去。
 * 这样站点不需要任何模型服务商的 API Key。
 *
 * 对外只模仿 OpenAI Chat Completions 的最小子集，站点原有的 AI 客户端不用改协议：
 *   POST /v1/chat/completions   { model, messages:[{role:"system"|"user", content}] }
 *   GET  /v1/models
 *   GET  /health
 *
 *   node bridge/claude-bridge.mjs --env <站点的 .env 路径>
 *
 * 配置（环境变量，或 --env 指向的文件里）：
 *   PLUS_AI_BRIDGE_TOKEN   必填，至少 16 个字符。站点调用时带上，防止本机其他程序或网页借用你的 Claude 额度
 *   PLUS_AI_BRIDGE_PORT    默认 8791
 *   PLUS_AI_BRIDGE_HOST    默认 127.0.0.1（Docker Desktop 的容器能通过 host.docker.internal 访问到）
 *   PLUS_AI_BRIDGE_MODEL   默认 sonnet；请求里没带 model 时用它（站点每次请求都会带上当前选的模型）
 *   PLUS_AI_BRIDGE_PARALLEL 同时最多跑几个 claude 进程，默认 2
 *   CLAUDE_BIN             claude 可执行文件，默认 claude
 *
 * 安全：每次调用都关掉全部工具、MCP、技能和用户设置，模型只能读提示词、输出文字，
 * 不能读写文件或执行命令——送审的内容来自外部网站，不能让它驱动本机的 Claude Code 做事。
 */
import { createServer as createHttpServer } from "node:http";
import { spawn } from "node:child_process";
import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const MAX_BODY = 1024 * 1024;
const MODEL_RE = /^[a-z0-9][a-z0-9.\-[\]]{0,60}$/i;
const KNOWN_MODELS = ["haiku", "sonnet", "opus"];

function sameToken(given, expected) {
  if (typeof given !== "string" || !expected) return false;
  return timingSafeEqual(createHash("sha256").update(given).digest(), createHash("sha256").update(expected).digest());
}

/**
 * 读凭据文件：只认 ANTHROPIC_* 、CLAUDE_CODE_* 和代理变量，别的行忽略。文件不存在返回空对象。
 * @returns {Record<string, string>}
 */
export function readAuthEnv(file) {
  let text;
  try { text = readFileSync(file, "utf8"); } catch { return {}; }
  const out = {};
  for (const line of text.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (!m || !/^(ANTHROPIC_[A-Z0-9_]+|CLAUDE_CODE_[A-Z0-9_]+|HTTPS?_PROXY|NO_PROXY|ALL_PROXY)$/i.test(m[1])) continue;
    const value = m[2].replace(/^(['"])(.*)\1$/, "$2");
    if (value) out[m[1]] = value;
  }
  return out;
}

/** 把 OpenAI 的 messages 拆成一段系统提示词和一段用户输入 */
export function splitMessages(messages) {
  if (!Array.isArray(messages) || !messages.length) return { error: "messages 必须是非空数组" };
  const text = (m) => (typeof m?.content === "string" ? m.content : Array.isArray(m?.content) ? m.content.map((p) => (typeof p?.text === "string" ? p.text : "")).join("") : "");
  const system = messages.filter((m) => m?.role === "system" || m?.role === "developer").map(text).join("\n\n").trim();
  const user = messages.filter((m) => m?.role === "user").map(text).join("\n\n").trim();
  if (!user) return { error: "缺少 user 消息" };
  return { system, user };
}

/**
 * 调一次本机的 claude。runner 可注入，测试时不真的起进程。
 * @returns {Promise<{ text: string, usage: object | null }>}
 */
export function runClaude({ bin, model, system, user, timeoutMs, workDir, env = {}, spawnImpl = spawn }) {
  return new Promise((resolvePromise, reject) => {
    const dir = mkdtempSync(join(workDir, "req-"));
    const cleanup = () => { try { rmSync(dir, { recursive: true, force: true }); } catch { /* 清不掉就留着 */ } };
    const args = ["-p", "--output-format", "json", "--model", model,
      // 关掉一切能动手的能力：送审内容是外部网页文字，只允许模型「读了然后回答」
      "--tools", "", "--strict-mcp-config", "--disable-slash-commands", "--no-session-persistence", "--setting-sources", ""];
    if (system) {
      // 系统提示词很长且带引号换行，走文件而不是命令行参数，避开 Windows 的参数转义
      const file = join(dir, "system.txt");
      writeFileSync(file, system, "utf8");
      args.push("--system-prompt-file", file);
    }
    let child;
    try {
      // 在空目录里跑：不读任何项目的 CLAUDE.md；不经过 shell，参数不会被二次解析
      child = spawnImpl(bin, args, { cwd: dir, windowsHide: true, stdio: ["pipe", "pipe", "pipe"], env: { ...process.env, ...env, MAX_THINKING_TOKENS: "0" } });
    } catch (err) {
      cleanup();
      return reject(new Error("启动 claude 失败：" + (err instanceof Error ? err.message : String(err))));
    }
    let out = "";
    let errOut = "";
    let done = false;
    const finish = (fn) => { if (done) return; done = true; clearTimeout(timer); cleanup(); fn(); };
    const timer = setTimeout(() => {
      try { child.kill(); } catch { /* 已退出 */ }
      finish(() => reject(new Error(`claude 超过 ${Math.round(timeoutMs / 1000)} 秒没有返回`)));
    }, timeoutMs);
    child.stdout.on("data", (d) => { out += d; if (out.length > 4 * 1024 * 1024) child.kill(); });
    child.stderr.on("data", (d) => { if (errOut.length < 4000) errOut += d; });
    child.on("error", (err) => finish(() => reject(new Error("启动 claude 失败：" + err.message + "（确认本机装了 Claude Code，或用 CLAUDE_BIN 指定路径）"))));
    child.on("close", (code) => finish(() => {
      let parsed = null;
      try { parsed = JSON.parse(out); } catch { /* 下面统一报错 */ }
      if (!parsed || typeof parsed !== "object") {
        return reject(new Error(`claude 退出码 ${code}，输出无法解析：${(errOut || out).trim().slice(0, 300)}`));
      }
      if (parsed.is_error || typeof parsed.result !== "string") {
        return reject(new Error("claude 报错：" + String(parsed.result ?? parsed.error ?? parsed.subtype ?? "未知错误").slice(0, 300)));
      }
      resolvePromise({ text: parsed.result, usage: parsed.usage ?? null });
    }));
    child.stdin.on("error", () => { /* 进程提前退出时写 stdin 会报 EPIPE，由 close 统一处理 */ });
    child.stdin.end(user, "utf8");
  });
}

export function createBridge(options = {}) {
  const token = options.token ?? process.env.PLUS_AI_BRIDGE_TOKEN ?? "";
  if (!token || token.length < 16) throw new Error("PLUS_AI_BRIDGE_TOKEN 未设置或太短（至少 16 个字符）");
  const defaultModel = options.model ?? (process.env.PLUS_AI_BRIDGE_MODEL || "sonnet");
  const bin = options.bin ?? process.env.CLAUDE_BIN ?? "claude";
  const parallel = Math.max(1, Math.min(Number(options.parallel ?? process.env.PLUS_AI_BRIDGE_PARALLEL ?? 2) || 2, 8));
  const timeoutMs = Math.max(5_000, Number(options.timeoutMs ?? 150_000));
  const run = options.run ?? runClaude;
  // 只给 claude 子进程用的环境变量（代理地址、登录凭据），不进桥接自己的日志和响应
  const childEnv = options.childEnv ?? {};
  const workDir = resolve(options.workDir ?? join(tmpdir(), "claude-bridge"));
  mkdirSync(workDir, { recursive: true });

  // 简单的并发闸：claude 每次都是一个独立进程，同时起太多既慢又容易撞额度
  let active = 0;
  const waiting = [];
  const acquire = () => new Promise((ok) => { if (active < parallel) { active += 1; ok(); } else waiting.push(ok); });
  const release = () => { const next = waiting.shift(); if (next) next(); else active -= 1; };
  const stats = { succeeded: 0, failed: 0, lastError: null, lastOkAt: null };

  const send = (res, status, body) => {
    res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "X-Content-Type-Options": "nosniff" });
    res.end(JSON.stringify(body));
  };
  const fail = (res, status, message) => send(res, status, { error: { message, type: "bridge_error" } });

  return createHttpServer((req, res) => {
    const path = new URL(req.url ?? "/", "http://localhost").pathname.replace(/\/+$/, "") || "/";
    if (path === "/health") return send(res, 200, { ok: true, model: defaultModel, active, queued: waiting.length, ...stats });
    const header = req.headers.authorization ?? "";
    if (!sameToken(header.startsWith("Bearer ") ? header.slice(7).trim() : "", token)) return fail(res, 401, "桥接密钥不对");
    if (path === "/v1/models" && req.method === "GET") {
      return send(res, 200, { object: "list", data: [...new Set([defaultModel, ...KNOWN_MODELS])].map((id) => ({ id, object: "model", owned_by: "claude-code" })) });
    }
    if (path !== "/v1/chat/completions") return fail(res, 404, "没有这个接口");
    if (req.method !== "POST") return fail(res, 405, "只支持 POST");
    // 只收 JSON：浏览器里的网页没法在不经预检的情况下发这种请求
    if (!/^application\/json\b/i.test(req.headers["content-type"] ?? "")) return fail(res, 415, "Content-Type 必须是 application/json");

    const chunks = [];
    let size = 0;
    let aborted = false;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) { aborted = true; fail(res, 413, "请求体超过 1 MB"); req.destroy(); return; }
      chunks.push(chunk);
    });
    req.on("end", async () => {
      if (aborted) return;
      let body;
      try { body = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { return fail(res, 400, "请求体不是合法 JSON"); }
      const model = typeof body?.model === "string" && body.model.trim() ? body.model.trim() : defaultModel;
      if (!MODEL_RE.test(model)) return fail(res, 400, "model 名称不合法");
      const parts = splitMessages(body?.messages);
      if (parts.error) return fail(res, 400, parts.error);
      await acquire();
      const started = Date.now();
      try {
        const { text, usage } = await run({ bin, model, system: parts.system, user: parts.user, timeoutMs, workDir, env: childEnv });
        stats.succeeded += 1;
        stats.lastOkAt = new Date().toISOString();
        console.log(`[bridge] ok model=${model} in=${parts.user.length}字 out=${text.length}字 ${Date.now() - started}ms`);
        send(res, 200, {
          id: "chatcmpl-" + randomUUID(),
          object: "chat.completion",
          created: Math.floor(Date.now() / 1000),
          model,
          choices: [{ index: 0, message: { role: "assistant", content: text }, finish_reason: "stop" }],
          usage: { prompt_tokens: usage?.input_tokens ?? 0, completion_tokens: usage?.output_tokens ?? 0, total_tokens: (usage?.input_tokens ?? 0) + (usage?.output_tokens ?? 0) },
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        stats.failed += 1;
        stats.lastError = message.slice(0, 200);
        console.warn(`[bridge] failed model=${model} ${Date.now() - started}ms ${message}`);
        fail(res, 502, message);
      } finally {
        release();
      }
    });
  });
}

// 直接运行（而不是被测试 import）时才监听端口
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const envAt = process.argv.indexOf("--env");
  if (envAt > 0 && process.argv[envAt + 1]) process.loadEnvFile(resolve(process.argv[envAt + 1]));
  const port = Number(process.env.PLUS_AI_BRIDGE_PORT ?? 8791) || 8791;
  const host = process.env.PLUS_AI_BRIDGE_HOST ?? "127.0.0.1";
  // 命令行的 Claude Code 用代理 / 网关登录时，凭据写在这个文件里（不进仓库，也不放站点的 .env：那个文件会整份传进容器）
  const authFile = process.env.PLUS_AI_BRIDGE_AUTH_ENV || join(homedir(), ".config", "freebie-radar", "bridge.env");
  const childEnv = readAuthEnv(authFile);
  console.log(`[bridge] auth: ${Object.keys(childEnv).length ? Object.keys(childEnv).join(", ") + " 来自 " + authFile : "用终端里 claude 自己的登录（没有 " + authFile + "）"}`);
  createBridge({ childEnv }).listen(port, host, () => {
    console.log(`[bridge] listening on http://${host}:${port}  model=${process.env.PLUS_AI_BRIDGE_MODEL || "sonnet"}  claude=${process.env.CLAUDE_BIN ?? "claude"}`);
  });
}
