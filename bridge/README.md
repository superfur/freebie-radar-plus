# 本机 Claude Code 桥接

> 这是两种本机 AI 方式里的「命令行的订阅（实时）」。另一种是 Claude 应用的定时任务，两种可以在网页上切换，总览见 `docs/local-ai.md`。
> 命令行走代理 / 网关登录时，凭据写在 `%USERPROFILE%.configreebie-radarridge.env`，见总览里的说明。

站点跑在 Docker 里，AI 定级改由本机已登录的 Claude Code 完成，不需要任何模型服务商的 API Key。

```
Docker 里的站点 ──http──▶ 本机桥接（127.0.0.1:8791）──▶ claude -p ──▶ 判定结果原路返回
```

容器调不到宿主机的命令行，所以需要这个桥接程序跑在宿主机上。它只有一个文件，只依赖 Node 自带模块。

## 前提

1. 本机装了 Claude Code，并且**在普通终端里已经登录**：打开一个终端运行 `claude`，能正常对话即可；提示未登录就执行 `/login`。
2. Node 20.12 及以上，Docker Desktop。

## 启动

```powershell
powershell -ExecutionPolicy Bypass -File scripts\start-local.ps1 -InstanceDir <放 .env 和 docker-compose.yml 的目录>
```

脚本会：在 `.env` 里生成桥接口令并写入 `PLUS_AI_BRIDGE_*`、删掉 `AI_API_KEY` 等服务商配置、启动桥接（日志在 `<目录>\logs\claude-bridge.log`）、执行 `docker compose up -d`。重复执行是安全的。停掉桥接用 `-StopBridge`。

电脑重启后桥接不会自己起来，需要再执行一次脚本（容器会随 Docker Desktop 自动恢复）。

## 站点侧的变化

设置了 `PLUS_AI_BRIDGE_URL` 之后：

- 全部 AI 请求（入库审核、补审、语义去重、连通测试）都走桥接。
- 库里保存的 API Key 在启动时清除；网页上提交的密钥、端点、模型不再生效，也不落库。
- 「AI 引擎」页的端点 / 密钥输入框隐藏，改为显示「正在使用本机的 Claude Code」，并提供 haiku / sonnet / opus 的模型切换。
- 单次请求超时放宽到 150 秒，并发压到 2。

去掉 `.env` 里的 `PLUS_AI_BRIDGE_URL` 并重启容器，就回到原来填端点和密钥的方式。

## 配置

| 变量 | 默认 | 说明 |
|---|---|---|
| `PLUS_AI_BRIDGE_URL` | 空 | 站点访问桥接的地址，Docker Desktop 下是 `http://host.docker.internal:8791` |
| `PLUS_AI_BRIDGE_TOKEN` | 脚本生成 | 桥接口令，至少 16 个字符；只是本机两个程序之间的口令，不是服务商密钥 |
| `PLUS_AI_BRIDGE_MODEL` | `sonnet` | 默认模型，也可以是 `haiku`、`opus`；之后可在网页「AI 引擎」里切换，网页上选的优先 |
| `PLUS_AI_BRIDGE_PORT` / `PLUS_AI_BRIDGE_HOST` | `8791` / `127.0.0.1` | 桥接监听地址 |
| `PLUS_AI_BRIDGE_PARALLEL` | `2` | 同时最多跑几个 claude 进程 |
| `CLAUDE_BIN` | `claude` | claude 可执行文件路径 |

## 安全与额度

- 送审的内容是外部网站上的文字。桥接每次调用都关掉 Claude Code 的全部工具、MCP、技能和用户设置，并在空目录里运行：模型只能读提示词、输出文字，不能读写文件或执行命令。
- 桥接只监听 `127.0.0.1`，调用必须带口令且必须是 JSON 请求，网页脚本和本机其他程序不能借用你的 Claude 额度。
- 每一批审核是一次 `claude -p` 调用，约 7 到 20 秒，消耗的是你 Claude 账号的额度。站点每隔几分钟采集一次，新内容多的时候调用会比较频繁。

## 排障

| 现象 | 原因 |
|---|---|
| 日志里 `Not logged in · Please run /login` | 本机的 Claude Code 没有登录：在终端里运行 `claude`，执行 `/login` |
| 「AI 引擎」连通测试失败，日志里没有任何请求 | 桥接没在运行，重新执行启动脚本 |
| 日志里 `超过 150 秒没有返回` | 一批条目太多或模型太慢：在「AI 引擎」里调小每批条数，或换回 `haiku` |
| `curl http://127.0.0.1:8791/health` | 查看桥接状态：成功 / 失败次数和最近一次错误 |
