# dsh-cua-driver-indicator · 维护者说明（中文）

> 这份文档给**维护者与排障的人**看。用户向的完整说明在仓库根目录的
> [README.md](../README.md)（**英文**，默认正文）与 [README.zh.md](../README.zh.md)（**中文**）；
> [README.en.md](../README.en.md) 现在只是一页「正文已迁到 README.md」的说明页；
> 版本历史在 [CHANGELOG.md](../CHANGELOG.md)。

- **当前版本**：**0.9.0**（与 `package.json` 的 `version` 一致）
- **宿主下限**：**DSH >= 0.3.0-rc.1**（`package.json` 的 `engines.dsh`）

## 插件跟的是哪条通道

0.9.0 起，插件只跟**一条**通道：宿主内置的「自动电脑操作」通道
（`@deepseek-ai/dsh-cua` 的 `cua` 工具与 `cua_run_code` 程序工具）。

宿主在 `cua/operation-submit` 里报出每一个操作，事件带着：

- `sessionId`：谁在开电脑；
- `method`：这个操作是什么（`click` / `typeText` / `pressKey` / `screenshot` …）；
- `finished`：原生请求结束时 settle 的 promise。

插件订阅这两个事件（`cua/operation-submit` 与 `cua/operation-prepare`），
把 `method` 翻成动作词画横幅。

> **这两个事件在不在宿主的事件目录里，取决于官方 CUA 包装没装。** 它们是
> `@deepseek-ai/dsh-cua` 在自己的 `declare module '@deepseek-ai/cordis'` 里加进
> `Events` 的：装了那个包，目录里就有；没装，目录里就没有，`cua/operation-submit`
> 永远不会发出。所以插件是**防着点订阅**的 —— 宿主没有这条通道时，插件什么也不画，
> 也不报错。

> 早期版本靠「工具名前缀」猜是哪个官方工具在跑，那套词表已经删掉了。

## 四件事与它们各自的真源

| 事 | 真源 | 代码位置 |
| --- | --- | --- |
| 文字条 | `cua/operation-submit` 的 `method` | `lib/channel.mjs`（状态机）+ `lib/index.js`（接线） |
| 动作词的语言 | 宿主 locale 服务 → 浏览器半边报来的语言 → 英文 | `lib/i18n.mjs` + `client.js` |
| 目标门槛 | `lib/goal.mjs` 的 `runGoalGate` | `lib/channel.mjs` 的 `goalGate` |
| 物理 Esc | 助手的键盘钩子 → `agent.cancel({kind:'user'}, {keepInbox:true})` | `lib/index.js` 的 `onStopRequest` |

## 路由：只有一条，报语言用

- 路径：`/api/__dsh_cua_indicator/locale`（POST，body `{ "locale": "zh-CN" }`）。
- **`/api/` 是本插件选的前缀，不是宿主限制。** 宿主按请求的 URL 路径匹配插件路由
  （`kind: 'exact'` 或 `kind: 'prefix'`），挂在哪儿都行 —— 别的插件就有挂在 `/api/`
  之外的（实测 `/plugins/dsh-agent-teams/state` 返回 401 而不是 404，说明路由在，
  只是要过鉴权）。这里选 `/api/` 只是给自己圈一个命名空间。
- **两端写法不同、指向同一个 URL。** 宿主侧注册带前导斜杠的 `/api/__dsh_cua_indicator/locale`；
  浏览器那一半写**不带前导斜杠**的 `api/__dsh_cua_indicator/locale`，由页面以应用根
  （`dsh-app://app/`）为基准解析成 `dsh-app://app/api/__dsh_cua_indicator/locale`。
  客户端若写成 `/api/…` 会解析到 `dsh-app://api/…`，那是另一个 URL。
- **两端的字符串必须互相对应**：宿主路径去掉前导斜杠 **==** 客户端路径。
- 路由走 `ctx.inject(['webServer'], …)`：**webServer 什么时候就绪，路由就什么时候挂上**。
  插件挂载那一刻 webServer 常常还没起来，所以不能同步取服务、取不到就放弃。

### 语言的优先级

`hostLocale ?? reportedLocale ?? 'en'`，三个字段各管一段：

| 字段 | 谁写它 | 什么时候说了算 |
| --- | --- | --- |
| `hostLocale` | `readHostLocale()`，每次画横幅前重读 | 宿主有 locale 服务时**总是**它说了算 |
| `reportedLocale` | 浏览器半边 POST 到上面那条路由 | 只在宿主没有 locale 服务（`hostLocale` 为空）时兜底 |
| `'en'` | 没有 | 两边都没有时 |

浏览器上报**不会覆盖**宿主语言：路由只写 `reportedLocale`，宿主值另存一份。
宿主语言改了也能跟上 —— `syncShow()` 每次画之前都重读一次。

## 排障时先看这两处痕迹

宿主侧（插件日志）：

- `the language route is registered (/api/__dsh_cua_indicator/locale)` —— 路由挂上了。
- `the language route could not be scheduled` / `… was refused` /
  `no web server on this host` / `the host context has no inject` —— 没挂上。
- `the host locale is <xx>` —— 宿主自己的 locale 服务答了，宿主语言优先。
- `this host has no locale service: the browser report is the language source` ——
  宿主没有 locale 服务（0.3.0-rc.1 就是这样），语言完全来自浏览器上报。
- `stopped by Escape: the running turn was cancelled` —— Esc 停住了这一回合。

浏览器侧（开发者工具控制台）：

- 取语言失败时是一条取不到状态的报错；浏览器那一半**不上报**失败，只报一次。

## 实测记录

- 真机（切换官方通道之后）：[2026-12-13-0.9.0-live.md](measurements/2026-12-13-0.9.0-live.md)
  —— 插件 `active`、目标门槛、横幅四段与「Esc 停止」、会话归属；未验：物理 Esc、英文界面、
  独立 web 实例。
- 切换前的静态读数：[2026-12-13-0.9.0.md](measurements/2026-12-13-0.9.0.md)（原「真机未切换」记录）。
- README 只写结论，原始读数在记录里；对外文案里的每个数字都要能在记录里找到原文。

## 版本号在哪些地方

- `package.json` 的 `version`：**0.9.0**（唯一事实来源）。
- 本文件顶部的「当前版本」：**0.9.0**。
- 根目录 [README.md](../README.md) 的第一条版本说明块：**0.9.0**。
- 主入口 `lib/index.js`：**没有**版本常量 —— 插件自己从不读自己的版本，所以不存在第二处会漂的数字。
- `tests/goal.test.mjs` 里有一条测试断言 README 与 `package.json` 的版本一致 ——
  改了一处就必须改另一处。
