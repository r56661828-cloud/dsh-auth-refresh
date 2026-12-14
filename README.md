# dsh-auth-refresh

> DSH Web UI 的会话自动续登插件 —— 登录态过期时一次点击（或全自动）重新连接，令牌全程不出本机。

DSH Web 的登录态有固定有效期。过期后浏览器停在 401 页面，只能回终端重启。这个插件在浏览器侧装一个 Service Worker：**只有当顶层导航拿到 401 时才介入**，把过期页面换成一张确认页（或后台直接续期），然后用 DSH 自己的授权流程换一枚新的签名 Cookie，再把你送回原来的工作区。

插件本身**不接触、不生成、不存储任何令牌**：签名仍由 DSH 的 `authorizeIndex` 完成，插件只负责在回环地址上发起一次带栅栏的跳转。

## 功能

- **两种模式**
  - `confirm`（默认）——401 导航被换成确认页，点一下「重新连接」。
  - `auto` ——后台自动续期并重新加载，用户无感。
- **回环栅栏**：`POST /__auth-refresh`（别名 `POST /auth`）只接受本机回环客户端、`Host` 为本机回环地址、且 `Sec-Fetch-Site` 为 `same-origin` / `none` 的请求，跨站导航一律 403。
- **短地址**：确认页同时开在 `/auth`，比 `/__auth-refresh` 好记，401 时可以直接在地址栏补一个 `/auth`。
- **临期提醒角标（默认静默）**：注册在 `sidebar.footer.action` 插槽里，但**平时渲染 `null`、不占任何位置**；只有会话剩余 ≤ 3 天时才出现一个紧凑胶囊（点一下即可提前续期），续期后立即消失。这样即使别人的侧边栏已经排满插件，也不会被它挤到。
- **令牌不上屏**：跳转目标由 `ctx.connection.authenticatedUrl()` 在服务端生成，地址栏不会短暂显示令牌；确认页带 `referrer-policy: no-referrer`。
- **卸载自清理**：插件被移除后，页面探针会注销残留的 Service Worker，不会留下一个拦截 401 的孤儿 worker。
- **中英双语**：按 `Accept-Language` 自动切换。

## 安装

从 Gitee 安装（需要 DSH ≥ 0.2.2-rc.5）：

```sh
dsh plugin --profile web add git+https://gitee.com/you-renjun/dsh-auth-refresh.git
```

装完重启一次 `dsh web`（或让 profile 的 patch 重新加载），然后刷新浏览器页面。页面加载时插件会自动注册 Service Worker。

> **首次使用提示**：Service Worker 只能在“认证成功后的页面”上注册，所以每个访问地址（`127.0.0.1` 与 `localhost` 是两个独立 origin）**第一次**需要人工打开一次 `http://<地址>:3080/auth`。登录成功后页面会显示一条一次性提示，并在左侧栏底部保留常驻会话角标；此后该地址遇到 401 会自动出现确认页，点一下即可恢复。浏览器不支持 Service Worker 时，提示会改为“请手动打开 `/auth`”。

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

`allowNonLoopback`（默认 `false`）控制第二道栅栏：默认只接受**回环客户端**（`127.0.0.1` / `::1`），这样即使 dsh web 被改成监听局域网地址，远程客户端也无法伪造 `Host: 127.0.0.1` 换取令牌。若你的浏览器必须经过非回环跳转才能到达 dsh（典型是 WSL **NAT** 模式下 Windows 浏览器经网关进入；WSL **镜像** 模式与原生 Linux 不受影响），把它设为 `true`，此时只剩 Host 与 `Sec-Fetch-Site` 两道校验：

```yaml
  config:
    allowNonLoopback: true
```

## 卸载

```sh
dsh plugin --profile web remove @you-renjun/dsh-auth-refresh
```

卸载后刷新一次页面，探针检测到 `/__dsh-auth/sw.js` 返回 404 就会注销 worker。

## 工作原理

| 路径 | 作用 |
|---|---|
| `GET /__auth-refresh` | 确认页（说明 + 一个按钮） |
| `POST /__auth-refresh` | 校验栅栏后 302 到当前进程的授权地址 |
| `GET /auth` / `POST /auth` | 上述两个入口的短地址别名 |
| `GET /__dsh-auth/sw.js` | Service Worker，模式在服务时注入 |

`webServer.tapIndex` 给每个认证后的 `index.html` 注入一段探针：worker 可用就注册，不可用就注销旧 worker。临期提醒是客户端插件（`client.js`），通过 `ctx.slots.register` 注册到 `sidebar.footer.action`，但只在最后 3 天渲染。

## 兼容性

- 需要 `engines.dsh >= 0.2.2-rc.5`。
- 只在 DSH Web（`dsh web`）下有意义；headless profile 里不会激活。
- Service Worker 需要安全上下文：`localhost` / `127.0.0.1` 满足条件，通过普通 HTTP 暴露到局域网的地址不满足。

## 许可证

[MIT](./LICENSE)