# PR 说明：移除 dsh-auth-refresh 的路由鉴权披露

> 目标文件：`data/plugins/r56661828-cloud__dsh-auth-refresh.yml`（仅此一处）
>
> 请求：删除描述末尾的中英文披露句——
> “其 HTTP 路由未做 DSH 权限校验，浏览器中打开的任意网页都可能直接调用。”
> “Its HTTP routes have no DSH access check, so a web page open in your browser could call them.”

## PR 标题

```
Remove route auth disclosure for you-renjun/dsh-auth-refresh
```

## 正文（可直接粘贴）

### 中文

```
这个插件的两个入口必须对未登录请求开放，因此没有接入要求已认证的准入层：

1. `POST /__auth-refresh` 是登录过期后的自助续登入口。`requestRejection` / `admit` 要求请求已登录，接入后插件会在唯一需要它的场景（会话已过期）返回 401，功能失效。
2. `GET /__dsh-auth/sw.js` 是 Service Worker 脚本，必须在未登录时取得到，否则无法拦截 401 导航。

入口自身有两道栅栏（`index.js:116` 的 `fenced()`）：
- 客户端源地址必须是回环（`index.js:97` 的 `loopbackPeer()`），`allowNonLoopback` 默认 false；
- `Host` 头必须是回环，且 `Sec-Fetch-Site` 仅允许 same-origin / none；该头缺失时要求 `Origin` 为空或同源。

实测（WSL2 镜像模式，dsh 监听 127.0.0.1:3080）：回环 POST → 302；伪造 `Host: 192.168.24.229:3080` → 403；非回环源地址（`curl --interface 192.168.24.229`）→ 403。令牌只通过 302 交给发起请求的浏览器，不进入页面、不写日志。

版本说明：本地开发与验证基线为 `0.2.2-rc.5`，该版本的 `WebRoute` 没有 `auth` 字段，因此 `engines.dsh` 如实写 `>=0.2.2-rc.5`，不声明本地未验证的 `>=0.2.3`。关于路径 B：0.2.3+ 的 `WebAuthPolicy` 为 `'anonymous' | 'required' | 'deny'`（默认 required），本插件入口应声明 `anonymous`；`required` 与路径 A 一样会导致 401。升级到含该字段的版本并实测后，会改用 `auth: 'anonymous'`。

边界如实说明：栅栏防浏览器跨站与远程伪造 Host，不防同机进程（同机进程本可从 journalctl 读取启动 token）；安全保证依赖 dsh web 只监听回环，监听放宽时第二道栅栏仍会拒绝非回环源地址。
```

### English

```
Both routes must stay reachable without an authenticated session, so the plugin cannot adopt an admission layer that requires one:

1. `POST /__auth-refresh` is the self-service relogin entry used after the session expires. `requestRejection` / `admit` require an authenticated request, so wiring them in would make the plugin return 401 in the only situation it exists for.
2. `GET /__dsh-auth/sw.js` is the Service Worker script; it must be fetchable while unauthenticated, otherwise it cannot intercept 401 navigations.

The entry points carry their own two-part fence (`fenced()`, `index.js:116`):
- the peer socket address must be loopback (`loopbackPeer()`, `index.js:97`), with `allowNonLoopback` defaulting to false;
- the `Host` header must be loopback, and `Sec-Fetch-Site` may only be same-origin / none; when that header is absent, `Origin` must be absent or same-origin.

Measured on WSL2 (mirrored networking, dsh bound to 127.0.0.1:3080): loopback POST → 302; forged `Host: 192.168.24.229:3080` → 403; non-loopback peer address (`curl --interface 192.168.24.229`) → 403. The token is handed to the requesting browser only through a 302; it never enters the page or a log.

Version note: the local development and verification baseline is `0.2.2-rc.5`, whose `WebRoute` has no `auth` field, so `engines.dsh` is stated honestly as `>=0.2.2-rc.5` rather than a locally unverified `>=0.2.3`. On path B: in 0.2.3+ `WebAuthPolicy` is `'anonymous' | 'required' | 'deny'` (default required); these entry points would need `auth: 'anonymous'`, since `required` fails exactly like path A. Once upgraded to a version with that field and verified locally, the plugin will switch to `auth: 'anonymous'`.

Boundaries, stated plainly: the fence blocks cross-site browser calls and remote clients forging Host; it does not defend against a same-machine process (which could already read the launch token from journalctl), and the guarantee assumes dsh web stays bound to loopback — if the listen address widens, the peer check still rejects non-loopback clients.
```

## 提交步骤

1. Fork `awesome-dsh-plugin/awesome-dsh-plugin`；
2. 编辑 `data/plugins/r56661828-cloud__dsh-auth-refresh.yml`，从 `description.en` 与 `description.zh` 末尾删除披露句；
3. 不要手工编辑 README（由脚本生成）；
4. 开 PR，标题与正文使用上方内容；
5. CI 通过后等待维护者复核。

## 备注

- 若维护者坚持要求 `engines.dsh >= 0.2.3`，可改为：先升级本地 dsh 到含 `auth` 字段的版本，实测 `auth: 'anonymous'` 生效后，再同时更新 `engines` 与代码，最后重提本 PR。
- 仓库内先例：PR #22483「remove route auth disclosure for morphz-ai/morphize#dsh-plugin」。
