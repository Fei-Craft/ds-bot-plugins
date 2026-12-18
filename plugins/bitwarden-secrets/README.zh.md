# DS Bot Bitwarden 密钥源插件

DS Bot 官方 Bitwarden / Vaultwarden 外部密钥源插件。它为 Settings → Tools → Secrets 与 `request_secret` 增加 `bw://` 引用来源。

需要 DS Bot >= 0.4.13，以及 Bitwarden CLI（`bw`）或 `rbw` CLI。

## 安装

从 DS Bot 官方插件目录安装 `ds-bot-bitwarden-secrets`，或把本目录作为本地 DSH bundle 安装。本包声明一个 DS Bot 原生插件：`ext:bitwarden-secrets`（`supportsPerBot: false`）。

## 引用

| 引用 | 含义 |
|---|---|
| `bw://<item>/password` | 登录密码 |
| `bw://<item>/username` | 登录用户名 |
| `bw://<item>/notes` | 条目备注 |
| `bw://<item>/uri` | 首个登录 URI |
| `bw://<item>/totp` | 当前一次性验证码 |
| `bw://<item>/field/<name>` | 自定义字段 |

`<item>` 支持 UUID 或精确条目名；同名冲突和字段缺失会明确报错。TOTP 值只做短期缓存。

## 配置

- `backend`：`auto`（默认）、`bw` 或 `rbw`。`auto` 优先 `bw`，仅在 `bw` 不可用时才回退 `rbw`。
- `serverUrl`：可选的 HTTPS 地址，必须与 CLI 当前登录的服务器一致。

## 安全

CLI 会话只保存在内存中。会采用环境中已有的 `BW_SESSION` 环境变量。主密码仅在本地受信任窗口输入，解锁尝试后立即清空。`rbw` 的锁定仅解除本插件的会话（detach），不会锁定外部 `rbw` daemon。

## 测试

```sh
node --test test/bitwarden.test.js
```
