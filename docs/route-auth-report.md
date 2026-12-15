# 收录评审意见与处理建议：HTTP 路由准入

> 状态：**尚未提交新 PR**。本文记录 awesome-dsh-plugin 维护者的评审原话与处理方案；代码侧已完成的加固见文末「变更记录」。
>
> 2026-12-14 下午 dsh 升级到 **0.3.0-rc.1** 后，路径 B 已在代码中落地（`auth: 'anonymous'` + `engines.dsh >= 0.3.0-rc.1`），同时替换了同版本里被移除的 `connection.authenticatedUrl()`。阻断与改造依据见「四、升级到 0.3.0-rc.1 后的复核」；重启后的浏览器端实测另行记录。
>
> 2026-12-15 上午 dsh 升级到 **0.3.0-rc.2** 后，上一轮主机侧改动已在重启后的进程中实测通过（未登录路由 200/302、栅栏 403），并按当前插件开发要求把 `engines.dsh` 收紧为 `>=0.3.0-rc.2`、把客户端角标文案接入 DSH locale 服务；见「五、升级到 0.3.0-rc.2 后的复核」。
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
- 2026-12-14 起有两道栅栏（`index.js` 的 `fenced()`）：
  1. **客户端源地址必须是回环**（`loopbackPeer()`，含 IPv4-mapped IPv6 归一化）。默认开启；`allowNonLoopback: true` 可放宽，供 WSL NAT 模式使用。
  2. `Host` 头必须是回环，且 `Sec-Fetch-Site` 为 `same-origin` 或 `none`；该头缺失时要求 `Origin` 为空或同源。
- 实测环境：WSL2，`.wslconfig` 为 `networkingMode=Mirrored`，dsh 监听 `127.0.0.1:3080`。结果：
  - 回环 POST → `302`；
  - 伪造 `Host: 192.168.24.229:3080` → `403`；
  - 非回环源地址（`curl --interface 192.168.24.229`）→ **`403`**，证明第二道栅栏生效。
- `engines.dsh` 为 `>=0.2.2-rc.5`（当时与本地开发基线一致；2026-12-14 下午已改为 `>=0.3.0-rc.1`，见第四节）。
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
   - 本地开发基线是 `0.2.2-rc.5`，该版本的 `WebRoute` 没有 `auth` 字段，因此 `engines` 如实写 `>=0.2.2-rc.5`，不声明本地未验证的 `>=0.2.3`；升级到含该字段的版本并实测后，再采用 `auth: 'anonymous'`；**（该条已于 2026-12-14 下午兑现，见第四节）**
   - 如实说明边界（同机进程、监听地址前提），不隐瞒。

   仓库里有先例：PR [#22483](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/pull/22483) 的标题就是「remove route auth disclosure for morphz-ai/morphize#dsh-plugin」。
4. ~~**暂不在代码里声明 `auth`**~~（已被升级推翻）：本地版本没有该字段，写上去会被静默忽略，属于“看起来接入了、实际没生效”的失真声明；等升级后实测通过再改。**2026-12-14 下午已升级到 0.3.0-rc.1，三条路由改为 `auth: 'anonymous'`；2026-12-15 在 0.3.0-rc.2 上完成主机侧实测（见第五节），浏览器端仍待复测。**
5. **升级后的可选加固**：改用 `auth: 'anonymous'` 并同步 `engines`；若还要进一步限制，可以参考 `dsh-workspace-radar` 的回环做法，但必须保留 `allowNonLoopback` 以兼容 WSL NAT 模式（镜像模式实测源地址为 `127.0.0.1`，不受影响）。**已落地。**

## 四、升级到 0.3.0-rc.1 后的复核（2026-12-14 16:2x）

### 实测到的两处硬阻断

| 探测 | 结果 | 原因 |
|---|---|---|
| `GET /auth`（无 cookie） | `401` | 路由未声明 `auth`，0.3.0 起缺省 `required` |
| `GET /__auth-refresh`（无 cookie） | `401` | 同上 |
| `GET /__dsh-auth/sw.js`（无 cookie） | `401` | 同上 |
| `POST /auth`（已登录） | `500` | `ctx.connection.authenticatedUrl()` 已不存在 |

### 依据

- `WebRoute.auth` 缺省即 `required`：`dsh-host-webserver/src/index.ts:123`（"Defaults to required"）与 `:781`（`auth ?? 'required'`）。
- 官方同类路由的写法就是匿名：`dsh-host-authentication-token/src/index.ts:107-108` 的 `CONNECT_PATH` 注册带 `auth: 'anonymous'`。
- `authenticatedUrl` 在 0.3.0-rc.1 只存在于 token 包内部（`browser-auth.ts:383`），`connection` 服务的公开成员里没有它（`dsh-client-connection/src/rpc-host.ts:58-67`）；官方升级指南 `docs/upgrade-guide/v0.2.2-rc.2/connection-page-peer/guide.zh.md:12` 记录它已从 Connection 移除。
- 替代通道是公开事件 `webserver/entry-url`（`dsh-host-webserver/src/index.ts:53`，mode `emit`），token 提供方正是它的监听者（`dsh-host-authentication-token/src/index.ts:200-202`）。按需 emit 即可拿到**当前进程**的授权地址，且不会拿到上一个进程的过期 token。

### 改造结果

- 三条路由显式 `auth: 'anonymous'`；写操作仍由 `fenced()`（回环源地址 + 回环 Host + `Sec-Fetch-Site`）把关，且 DSH 连接层对匿名请求仍先做 Host/Origin 校验（`dsh-client-connection/src/rpc-host.ts:89-90`）。
- `handlePost` 改为 `ctx.emit(ctx.webServer, 'webserver/entry-url', base, entries)`，取 `open === true` 的条目并校验 origin 与请求 Host 同源，否则 `503`。
- `engines.dsh` 收紧为 `>=0.3.0-rc.1`（不再声明未验证的旧版本区间）。
- 反向代理风险如实写入 README：代理若把 `Host` 改写成 `127.0.0.1`，栅栏失效。

## 五、升级到 0.3.0-rc.2 后的复核（2026-12-15 上午）

### 版本差异

- 本机 `dsh --version` 与安装目录 `package.json` 均为 **0.3.0-rc.2**（安装文件时间 2026-12-15 09:30）。
- 对比 rc.1 安装包：`docs/upgrade-guide/v0.3.0-rc.2/` 只新增一项 `cua-native-cleanup`（清理旧 Computer Use 原生构建产物），不涉及插件 API；`docs/user/develop` 两版逐字节一致；cookbook 的差异只是 CUA 目录与文档链接调整。结论：rc.1 的 `auth: 'anonymous'` + `webserver/entry-url` 对齐无需再改。
- 当前插件开发要求要求 `engines.dsh` 以**运行版本**为下限（精确复制 prerelease 后缀）。上一轮写的 `>=0.3.0-rc.1` 已过期，本次改为 `>=0.3.0-rc.2`；插件版本保持 `1.1.0`（该版本尚未提交发布）。

### 主机侧实测（重启后的 0.3.0-rc.2 进程）

| 探测 | 结果 |
|---|---|
| `GET /auth`（无 cookie） | `200`（确认页） |
| `GET /__auth-refresh`（无 cookie） | `200` |
| `GET /__dsh-auth/sw.js`（无 cookie） | `200` |
| `GET /`（无 cookie） | `401`，标题 `Connect to this Host` |
| `POST /auth`（回环、`Sec-Fetch-Site: same-origin`） | `302`，`Location` 为当前进程授权地址（令牌未记录到文档） |
| `POST /auth`（`Sec-Fetch-Site: cross-site`） | `403` |
| `POST /auth`（`--interface 192.168.24.229` 非回环源） | `403` |
| `POST /auth`（伪造 `Host: 192.168.24.229:3080`） | `403` |
| 用 302 的地址换取 cookie 后 `GET /` | `200`；已有 cookie 时 `POST /auth` → `302` |

> **11:10 复测与重启确认**：上表在 2026-12-15 10:57–10:58 于升级重启后的 0.3.0-rc.2 进程取得。11:10 在同一进程（未重启）复测时 `POST /auth` 曾返回 `503`（`no login token is available`），`GET /auth` 仍为 `200`；该进程注入的探针仍是启动时加载的旧版本，说明文件改动没有被热加载。已把 `authenticatedTarget()` 改为：Cordis 0.3 的 `emit()` 抛 AggregateError 时仍检查已收集的 `entries`，并仅在最终取不到目标时 `logger.warn`。2026-12-15 11:29 用户重启 `dsh-web`（systemd 启动时间 11:28:38，新进程 pid 29142）后完整矩阵再次通过：未登录三条路由 200、回环同源 `POST /auth` 302、跨站/非回环源/伪造 Host 403、302 地址换 cookie 200、带 cookie `GET /` 200 且 `POST /auth` 302；注入探针已是新代码，服务下发的客户端包包含 `locale.register` / `provideLocale`。

### 本次对齐调整

- `package.json`：`engines.dsh` → `>=0.3.0-rc.2`；`dsh.client.inject` 声明 `@deepseek-ai/dsh-client-ui-sidebar` 与 `@deepseek-ai/dsh-client-locale`。
- `client.js`：不再读取 `navigator.language` 硬编码双语；在 `apply` 中通过 `ctx.effect(() => ctx.locale.register(ns, { zh, en }))` 注册字典，slot 选项声明 `locale: ns`，组件用框架注入的 `props.t` 渲染文案；插件 `inject` 增加 `locale`。
- `index.js`：注入页面的首次提示语言改为优先读 `document.documentElement.lang`（DSH locale 服务会写入当前语言），回退 `navigator.language`。
- `index.js`：`authenticatedTarget()` 在 `webserver/entry-url` 的 `emit()` 抛错时不再直接放弃，继续检查已收集条目；拿不到目标且 emit 抛错时才记录 warn。
- 新增 `test/client.test.mjs` 4 条（`inject` 含 slots+locale、zh/en 字典键集一致、slot 声明 locale 与动态 label、`props.t` 驱动渲染）；`test/routes.test.mjs` 新增 1 条 emit 抛错后仍能 302；`npm test` 共 13 条全部通过。

### 尚未验证

- 本次未在真实浏览器里复跑 Service Worker 拦截、确认页点击与角标渲染/切换语言；host 路由矩阵与客户端包下发是 live 实测，浏览器端交互仍是“单元测试覆盖”。

## 变更记录

- 2026-12-14：`engines.dsh` 由 `>=0.2.2-rc.1` 同步为 `>=0.2.2-rc.5`（本地基线）；新增回环源地址校验与 `allowNonLoopback`；新增首次使用的一次性提示；实测非回环源地址返回 `403`。
- 2026-12-14 下午（dsh 0.3.0-rc.1）：三条路由声明 `auth: 'anonymous'`；用 `webserver/entry-url` 取代已移除的 `connection.authenticatedUrl()`；`engines.dsh` 收紧为 `>=0.3.0-rc.1`。
- 2026-12-15 上午（dsh 0.3.0-rc.2）：`engines.dsh` 收紧为 `>=0.3.0-rc.2`；客户端角标接入 DSH locale 服务并声明 `dsh.client.inject`；新增客户端测试；主机侧路由矩阵在 rc.2 上 live 复测通过（期间未重启进程曾出现 503，已加 emit 异常兜底；11:28 重启后完整矩阵复测通过）。
