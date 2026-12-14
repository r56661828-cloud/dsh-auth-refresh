# 收录评审意见与处理建议：HTTP 路由准入

> 状态：**尚未提交新 PR**。本文记录 awesome-dsh-plugin 维护者的评审原话与处理方案；代码侧已完成的加固见文末「变更记录」。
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

## 二、本仓库的实际情况（2026-12-14 核对）

- `index.js:238` 与 `index.js:255` 用 `webServer.register` 注册了 `GET/POST /__auth-refresh` 和 `GET /__dsh-auth/sw.js`。插件已经注入了 `connection`，但只用它取重新登录的地址，没有调用准入层。
- 2026-12-14 起有两道栅栏（`index.js:116` 的 `fenced()`）：
  1. **客户端源地址必须是回环**（`index.js:97` 的 `loopbackPeer()`，含 IPv4-mapped IPv6 归一化）。默认开启；`allowNonLoopback: true` 可放宽，供 WSL NAT 模式使用。
  2. `Host` 头必须是回环，且 `Sec-Fetch-Site` 为 `same-origin` 或 `none`；该头缺失时要求 `Origin` 为空或同源。
- 实测环境：WSL2，`.wslconfig` 为 `networkingMode=Mirrored`，dsh 监听 `127.0.0.1:3080`。结果：
  - 回环 POST → `302`；
  - 伪造 `Host: 192.168.24.229:3080` → `403`；
  - 非回环源地址（`curl --interface 192.168.24.229`）→ **`403`**，证明第二道栅栏生效。
- `engines.dsh` 为 `>=0.2.2-rc.5`，与本地开发基线一致。
- 首次使用：Service Worker 只能在认证成功后的页面注册，所以每个 origin 第一次遇到 401 时需要人工打开一次 `/__auth-refresh`；登录成功后页面会显示一次性提示说明这一点（不强制、不跳转）。

### 风险边界（如实说明）

- 栅栏防的是**浏览器跨站调用**与**远程客户端伪造 Host**；不防同机进程——同机进程本来就能从 `journalctl` 读到启动 token，威胁等价。
- 安全保证依赖 dsh web 只监听回环（本机默认 `127.0.0.1:3080`）。若监听地址放宽到局域网，第二道栅栏仍会拒绝非回环源地址；此时若再开启 `allowNonLoopback`，就只剩 Host 与 `Sec-Fetch-Site` 校验，需要重新评估。

## 三、建议怎么处理

1. **不照搬路径 A**（原判断保留）：`requestRejection` / `admit` 要求请求已登录，与本插件“登录过期后把人接回来”的职责直接冲突；`sw.js` 也必须在未登录时取得到，否则接不住 401 导航。
2. **路径 B 的正确取值是 `anonymous`，不是 `required`**：0.2.3-alpha.4 与 0.3.0-rc.1 的类型定义中，`WebRoute` 新增了 `auth?: WebAuthenticationRule`，且 `WebAuthPolicy = 'anonymous' | 'required' | 'deny'`（默认即 `required`）。本插件的两个入口必须声明 `auth: 'anonymous'`；维护者原话里的 `required` 与路径 A 一样会让插件在未登录时返回 401，功能失效。
3. **开 PR 向维护者说明并请求撤掉披露**，只改 `data/plugins/r56661828-cloud__dsh-auth-refresh.yml`。说明要点：
   - 入口必须对未登录请求开放（续登入口与 Service Worker 脚本）；
   - 已加两道栅栏：回环源地址、回环 Host、`Sec-Fetch-Site` 元数据；
   - 本地开发基线是 `0.2.2-rc.5`，该版本的 `WebRoute` 没有 `auth` 字段，因此 `engines` 如实写 `>=0.2.2-rc.5`，不声明本地未验证的 `>=0.2.3`；升级到含该字段的版本并实测后，再采用 `auth: 'anonymous'`；
   - 如实说明边界（同机进程、监听地址前提），不隐瞒。

   仓库里有先例：PR [#22483](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/pull/22483) 的标题就是「remove route auth disclosure for morphz-ai/morphize#dsh-plugin」。
4. **暂不在代码里声明 `auth`**：本地版本没有该字段，写上去会被静默忽略，属于“看起来接入了、实际没生效”的失真声明；等升级后实测通过再改。
5. **升级后的可选加固**：改用 `auth: 'anonymous'` 并同步 `engines`；若还要进一步限制，可以参考 `dsh-workspace-radar` 的回环做法，但必须保留 `allowNonLoopback` 以兼容 WSL NAT 模式（镜像模式实测源地址为 `127.0.0.1`，不受影响）。

## 变更记录

- 2026-12-14：`engines.dsh` 由 `>=0.2.2-rc.1` 同步为 `>=0.2.2-rc.5`（本地基线）；新增回环源地址校验与 `allowNonLoopback`；新增首次使用的一次性提示；实测非回环源地址返回 `403`。
