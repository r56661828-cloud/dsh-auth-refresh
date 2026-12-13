# 收录评审意见与处理建议：HTTP 路由准入

> 状态：**未处理**。本文只记录 awesome-dsh-plugin 维护者的评审原话和处理建议，没有改动任何代码。
>
> 来源：收录 PR [#22507](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/pull/22507)，已于 2026-12-12 16:22 UTC 合入。
> 维护者 fkysly 于 16:29 UTC 留下评论：[原文](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/pull/22507#issuecomment-7655590710)。

## 一、评审原话

> 已合入！复核代码发现插件通过 `webServer.register` 注册了 HTTP 路由且未接入 DSH 宿主准入层（`connection.requestRejection` / `connection.admit` 或 `connection.fetch.register`），同时 `engines.dsh` 未限定为 `>=0.2.3`，因此合入后已在描述末尾补充了中英文 HTTP 路由风险披露。
>
> 后续如需移除该提示，可任选以下两条路径之一调整并在新 PR 中同步更新描述：
> 1. **路径 A**：在路由入口接入 `connection.requestRejection(req)` / `connection.admit(req)` 或迁移至 `connection.fetch.register`。
> 2. **路径 B**：若改用 DSH 0.2.3+ 原生路由鉴权，请在 `package.json` 中将 `engines.dsh` 限定为 `>=0.2.3` 并声明路由 `auth: "required"`。

条目描述的末尾因此被追加了一句，中英文各一条：

> 其 HTTP 路由未做 DSH 权限校验，浏览器中打开的任意网页都可能直接调用。
>
> Its HTTP routes have no DSH access check, so a web page open in your browser could call them.

## 二、建议

### 本仓库的实际情况

- `index.js:202` 和 `index.js:219` 用 `webServer.register` 注册了 `GET/POST /__auth-refresh` 和 `GET /__dsh-auth/sw.js`。插件已经注入了 `connection`，但只用它取重新登录的地址，没有调用准入层。
- `POST /__auth-refresh` 有自己写的一道栅栏 `fenced()`（`index.js:82`）：要求 `Host` 头是回环地址，且 `Sec-Fetch-Site` 是 same-origin 或 none；浏览器没带这个头时，要求 `Origin` 为空或同源。所以浏览器里跨站的网页调用不了它。
- `engines.dsh` 目前是 `>=0.2.2-rc.1`。

### 建议怎么处理

1. **不要照搬路径 A。** `requestRejection` 要求请求已登录，没登录返回 401。而这个插件的职责恰恰是在登录过期之后把人接回去：过期时的请求本来就是未登录状态，加上这道校验，插件会在最需要它的时候失效。`GET /__dsh-auth/sw.js` 同理，Service Worker 脚本必须在未登录时也取得到，否则接不住 401 的导航。
2. **建议开新 PR 向维护者说明这一点，请他们去掉这句披露。** 说明的要点：这是重新登录的入口，必须对未登录请求开放；它靠自己的栅栏挡住跨站网页；令牌只通过 302 交还给发起请求的浏览器。新 PR 只改 `data/plugins/r56661828-cloud__dsh-auth-refresh.yml`。仓库里有先例，#22483 的标题就是「remove route auth disclosure for morphz-ai/morphize#dsh-plugin」。
3. **说明时如实讲清栅栏的边界。** 现在的 `fenced()` 只看 `Host` 头和浏览器带上的请求头，不看连接本身来自哪个地址，而非浏览器客户端可以自己填这些头。只要 DSH web 只监听 `127.0.0.1`，能发出这种请求的只有本机进程。这一点不隐瞒，维护者更容易接受。
4. **以后若要加固，可以对齐 dsh-workspace-radar 的做法。** 那边的栅栏还要求连接地址是回环，带转发头的请求一律拒绝。这是后续可选的改进，不在这次处理范围内。
