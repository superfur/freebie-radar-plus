# 发布接口（云服务器上运行）

本机的站点负责采集、AI 定级和选稿；这个小程序放在云服务器上，只做两件事：
接收本机每天发布的稿件，并对外提供只读接口，给公众号后台、群机器人、小程序等调用。

它不采集、不调 AI、没有数据库，只有一个文件 `server.mjs`，只依赖 Node 自带模块。

```
本机（采集 + 选稿）  ──每天发布──▶  云服务器（本程序）  ◀──读取──  公众号 / 群机器人 / 其他
```

## 部署

需要 Node 18 及以上，或者 Docker。把 `publisher/` 这个目录传到服务器即可。

先生成一个发布密钥（至少 16 个字符），本机和服务器两边要一致：

```bash
node -e "console.log(require('crypto').randomBytes(24).toString('base64url'))"
```

**方式一：直接用 Node 运行**

```bash
PUBLISH_TOKEN=上面生成的密钥 PORT=8790 DATA_DIR=/var/lib/radar-publisher node server.mjs
```

长期运行建议交给 systemd 或 pm2 托管，例如 `pm2 start server.mjs --name radar-publisher`（环境变量写进 pm2 的配置或 shell）。

**方式二：Docker**

```bash
docker build -t radar-publisher .
docker run -d --name radar-publisher --restart unless-stopped \
  -p 8790:8790 -v radar-publisher-data:/data \
  -e PUBLISH_TOKEN=上面生成的密钥 \
  radar-publisher
```

部署后检查：`curl http://服务器地址:8790/health` 应返回 `{"ok":true,...}`。
记得在云服务器的安全组里放行这个端口。

## 本机这边的配置

在本机站点的 `.env` 里加上，然后重启站点：

```env
# 云服务器上本程序的地址（不带结尾的斜杠）
PLUS_PUBLISH_URL=http://服务器地址:8790
# 和服务器上的 PUBLISH_TOKEN 一致
PLUS_PUBLISH_TOKEN=上面生成的密钥
# 可选：每天几点（北京时间，0-23）之后自动发布当天的稿件；不设就只在你点「发布」时发
# PLUS_PUBLISH_AUTO_HOUR=9
```

之后在站点的「每日选稿」页点「发布到云服务器」即可。同一天重复发布会覆盖当天的内容。

## 环境变量

| 变量 | 默认 | 说明 |
|---|---|---|
| `PUBLISH_TOKEN` | 必填 | 发布密钥，至少 16 个字符 |
| `READ_TOKEN` | 空 | 设了之后读取接口也要带密钥；不设则任何人都能读 |
| `PORT` / `HOST` | `8790` / `0.0.0.0` | 监听地址 |
| `DATA_DIR` | `./data` | 稿件存放目录，每天一个 JSON 文件 |
| `KEEP_DAYS` | `180` | 超过这个天数的旧稿件在下次发布时清理 |

## 接口

读取接口都支持跨域。设置了 `READ_TOKEN` 时，用请求头 `Authorization: Bearer <密钥>` 或地址参数 `?token=<密钥>`。

| 接口 | 说明 |
|---|---|
| `GET /v1/daily/latest` | 最新一期的完整内容（JSON） |
| `GET /v1/daily/latest?format=html` | 最新一期的公众号排版（HTML 片段）；`format` 还可以是 `markdown`、`text` |
| `GET /v1/daily/2026-12-10` | 指定日期的一期，同样支持 `format` |
| `GET /v1/daily?limit=30` | 最近各期的列表：日期、标题、条数、发布时间 |
| `GET /v1/items/latest` | 最新一期的条目平铺列表；`?section=coupon` 只看某个版块 |
| `GET /health` | 健康检查，返回最新一期的日期 |
| `POST /v1/publish` | 写入一天的稿件，需要 `PUBLISH_TOKEN`，由本机站点调用 |

版块的 key：`freebie` 免费福利、`coupon` 电商好价、`takeout` 外卖到店、`cashback` 支付返利。

一期内容的结构：

```json
{
  "date": "2026-12-10",
  "title": "12月10日羊毛精选",
  "intro": "…", "outro": "…",
  "count": 12,
  "publishedAt": "2026-12-10T01:30:00.000Z",
  "sections": [
    { "key": "coupon", "label": "电商好价", "items": [
      { "id": 3760, "title": "…", "note": "一句话点评", "price": 56.8, "isFree": false,
        "category": "coupon", "categoryLabel": "电商好价", "kind": "deal", "kindLabel": "特价好价",
        "url": "https://…", "imageUrl": "https://…", "expiresAt": null, "codes": [] }
    ] }
  ],
  "html": "…", "markdown": "…", "text": "…"
}
```

## 安全说明

- 发布密钥用常量时间比较；请求体上限 2 MB；每个 IP 每分钟最多 120 次请求。
- 收到的稿件只保留认识的字段并限制长度，条目链接只接受 http(s)。
- 程序本身不提供 HTTPS。公网使用建议前面加一层 Nginx / Caddy 做 HTTPS，否则发布密钥在传输中是明文。
- 国内云服务器用域名对外提供服务需要备案；只用 IP 加端口访问不需要。
