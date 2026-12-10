#!/usr/bin/env node
// 生成 Claude 桌面应用定时任务的提示词（freebie-radar-plus，见 docs/local-ai.md）：
// 把 scripts/local-review/app-review.md 里的 {{REPO}} 换成这台电脑上仓库的绝对路径，
// 写到 ~/.claude/scheduled-tasks/radar-review/SKILL.md。做法和 septem.me 的 deep-app-tasks.mjs 一样。
//
//   node scripts/review-app-task.mjs           已有的 SKILL.md 不动
//   node scripts/review-app-task.mjs --force   覆盖已有的（仓库挪了位置、或改了 app-review.md 之后）
//
// 只生成提示词文件。什么时候跑是登记在应用里的：在应用侧栏「Scheduled」里建同名任务。
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const TASK = { name: "radar-review", source: "app-review.md", description: "资源雷达的 AI 定级：取一批新采集的条目，逐条判定后写回站点", when: "每 3 小时一次（比如 08:00 到 23:00），或者按你的额度调稀" };

const force = process.argv.includes("--force");
const here = path.dirname(fileURLToPath(import.meta.url));
// 提示词里统一用正斜杠：Windows 上 node 也认，还省得模型去处理反斜杠转义
const repo = path.resolve(here, "..").replaceAll("\\", "/");
const file = path.join(os.homedir(), ".claude", "scheduled-tasks", TASK.name, "SKILL.md");

if (fs.existsSync(file) && !force) {
  console.log(`已存在，没有改动：${file}（要覆盖加 --force）`);
} else {
  const body = fs.readFileSync(path.join(here, "local-review", TASK.source), "utf8").replaceAll("{{REPO}}", repo);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `---\nname: ${TASK.name}\ndescription: ${TASK.description}\n---\n\n${body}`);
  console.log(`已写入：${file}`);
}

console.log(`\n仓库路径：${repo}`);
console.log("接着在 Claude 桌面应用侧栏「Scheduled」里确认这个任务：");
console.log(`  ${TASK.name}　${TASK.when}`);
console.log("列表里没有的话新建同名任务，提示词用上面那个文件里的正文，工作目录选这个仓库，权限模式选 Auto。");
