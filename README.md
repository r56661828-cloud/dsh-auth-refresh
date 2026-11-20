# dsh-auth-refresh

> DSH Web UI 的会话自动续登插件 —— 登录态过期时一次点击（或全自动）重新连接，令牌全程不出本机。

DSH Web 的登录态有固定有效期。过期后浏览器停在 401 页面，只能回终端重启。这个插件在浏览器侧装一个 Service Worker：**只有当顶层导航拿到 401 时才介入**，把过期页面换成一张确认页（或后台直接续期），然后用 DSH 自己的授权流程换一枚新的签名 Cookie，再把你送回原来的工作区。

插件本身**不接触、不生成、不存储任何令牌**：签名仍由 DSH 的 `authorizeIndex` 完成，插件只负责在回环地址上发起一次带栅栏的跳转。

## 功能

- **两种模式**
  - `confirm`（默认）——401 导航被换成确认页，点一下「重新连接」。
  - `auto` ——后台自动续期并重新加载，用户无感。
- **回环栅栏**：`POST /__auth-refresh` 只接受 `Host` 为本机回环地址、且 `Sec-Fetch-Site` 为 `same-origin` / `none` 的请求，跨站导航一律 403。
- **令牌不上屏**：跳转目标由 `ctx.connection.authenticatedUrl()` 在服务端生成，地址栏不会短暂显示令牌；确认页带 `referrer-policy: no-referrer`。
- **卸载自清理**：插件被移除后，页面探针会注销残留的 Service Worker，不会留下一个拦截 401 的孤儿 worker。
- **中英双语**：按 `Accept-Language` 自动切换。

## 安装

从 Gitee 安装（需要 DSH ≥ 0.2.2-rc.1）：

```sh
dsh plugin --profile web add git+https://gitee.com/you-renjun/dsh-auth-refresh.git
```

装完重启一次 `dsh web`（或让 profile 的 patch 重新加载），然后刷新浏览器页面。页面加载时插件会自动注册 Service Worker。

> 本包不含构建脚本，`client.js` 类产物也不存在，因此**不需要 `allowBuilds` 授权**。

## 配置

默认 `confirm` 模式。要改成全自动，在 profile 的 patch 里覆盖这一行的 `config`：

```yaml
- id: dsh-auth-refresh
  name: '@you-renjun/dsh-auth-refresh'
  config:
    mode: auto
```

`mode` 只接受 `confirm` 和 `auto`，其它值一律按 `confirm` 处理。

## 卸载

```sh
dsh plugin --profile web remove @you-renjun/dsh-auth-refresh
```

卸载后刷新一次页面，探针检测到 `/__dsh-auth/sw.js` 返回 404 就会注销 worker。

## 工作原理

| 路径 | 作用 |
|---|---|
| `GET /__auth-refresh` | 确认页（说明 + 一个按钮） |
| `POST /__auth-refresh` | 校验回环栅栏后 302 到当前进程的授权地址 |
| `GET /__dsh-auth/sw.js` | Service Worker，模式在服务时注入 |

`webServer.tapIndex` 给每个认证后的 `index.html` 注入一行探针：worker 可用就注册，不可用就注销旧 worker。

## 兼容性

- 需要 `engines.dsh >= 0.2.2-rc.1`。
- 只在 DSH Web（`dsh web`）下有意义；headless profile 里不会激活。
- Service Worker 需要安全上下文：`localhost` / `127.0.0.1` 满足条件，通过普通 HTTP 暴露到局域网的地址不满足。

## 许可证

[MIT](./LICENSE)