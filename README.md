# Polymarket 世界杯盘口监控

只读页面，用于刷新查看 Polymarket 上与 2026 世界杯相关的市场盘口，并回测已完赛胜平负预测命中率。

## 启动

```bash
npm start
```

默认端口：`http://localhost:4177`

也可以指定端口：

```bash
PORT=4188 npm start
```

健康检查：

```bash
curl http://localhost:4177/healthz
```

## 数据来源

- Gamma API：搜索世界杯事件和市场。
- CLOB API：读取公开 midpoint、spread 和 order book。

## 为什么不使用 Relayer API Key

当前页面只读取公开盘口数据，不下单、不撤单、不查询私有账户数据。根据 Polymarket 文档，Gamma API 和 CLOB 的市场数据端点是公开接口，不需要认证。

截图里的 relayer key 属于交易/身份相关能力，不应放到浏览器前端，也不应提交到代码仓库。如果后续要做交易功能，应改为本地 `.env` + 后端签名代理。

## 使用方式

1. 打开页面。
2. 点击「刷新数据」拉取当前世界杯单场盘口。
3. 查看「历史胜负分析」回测 Polymarket 已完赛预测命中率。
4. 按日期筛选每场比赛盘口。

## 稳定公网部署方案

推荐用 Render Web Service 或任意支持 Docker 的云平台部署。不要使用 localtunnel/ngrok 这类临时隧道做正式分享。

### 方案 A：Render（推荐，最快）

1. 建议把 `tools/polymarket-worldcup-monitor` 单独放到一个私有 GitHub 仓库，或在 Render 中设置 Root Directory 为 `tools/polymarket-worldcup-monitor`。
2. Render 新建 `Web Service`，连接仓库。
3. Runtime 选择 `Docker`。
4. Root Directory 填：`tools/polymarket-worldcup-monitor`（如果你只上传这个目录，则留空）。
5. Health Check Path 填：`/healthz`。
6. 选择至少 `Starter` 计划可避免免费实例休眠；免费计划也能生成稳定 URL，但长时间无人访问后首次打开会变慢。
7. 部署完成后，Render 会提供类似 `https://polymarket-worldcup-monitor.onrender.com` 的稳定公网链接。

本目录已包含：

- `Dockerfile`：容器部署入口。
- `.dockerignore`：镜像构建忽略项。
- `render.yaml`：Render Blueprint 示例。

### 方案 B：任意 VPS / 云服务器

```bash
docker build -t polymarket-worldcup-monitor .
docker run -d --restart unless-stopped -p 80:4177 polymarket-worldcup-monitor
```

如果要绑定自己的域名，把域名解析到服务器，再用 Nginx/Caddy 反代到 `127.0.0.1:4177`。

## 注意

Polymarket 未必会为每场世界杯比赛都提供胜平负/比分市场。页面只展示接口实际返回的数据，不生成模拟盘口。
