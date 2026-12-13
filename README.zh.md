# dsh-cua-driver-indicator

[English](README.md) | 中文

> **0.9.0：只跟一条通道，只做官方没有的四件事**
>
> **从 0.9.0 起只支持 DSH >= 0.3.0-rc.1。** 本插件只跟一条通道：DSH 官方内置的
> 「自动电脑操作」通道 —— `@deepseek-ai/dsh-cua` 的 `cua` 工具与 `cua_run_code`
> 程序工具。更老的宿主上本插件什么也不做。
>
> 本插件**仍然不做任何桌面动作**：不点击、不选窗口、不发按键。它只让官方通道
> 看得见，做的是官方通道没有的四件事：
>
> 1. **屏幕文字条。** 宿主在 `cua/operation-submit` 里报出每一个操作，插件把操作的
>    `method` 翻成动作词，显示
>    `DSH 正在控制电脑 · 会话《<会话标题>》 · <动作> · 目标：<目标>`。
>    会话段说明是谁在开电脑，动作段说明官方通道此刻正在做什么，目标段说明这一轮要干什么。
> 2. **动作词跟随用户读界面的语言。** 宿主自己的 locale 服务只要存在就优先；宿主没有时，
>    浏览器半边读出它看得到的语言并报给宿主半边。内置八种语言
>    （`zh`/`en`/`ja`/`de`/`es`/`fr`/`pt`/`ru`）；某种语言缺某个词条时回落到**英文**。
>    DSH 0.3.0-rc.1 上宿主没有 locale 服务，所以实际生效的是浏览器上报这一路。
> 3. **目标门槛。** 没声明目标就去动桌面的会话会被**退回一次**，退回的错误是模型能照着做的；
>    同一回合里的重试放行。门槛是软的：它教模型先报备，绝不把会话锁在桌面外面。
> 4. **物理 Esc。** 它变成一次真停止：宿主自己的
>    `agent.cancel({ kind: 'user' }, { keepInbox: true })` —— 和界面上的停止按钮一模一样。
>    整个回合停下，不是只停下一次调用。
>
> **0.9.0 删掉了什么**（旧通道彻底没有了）：
>
> - 旧的原生驱动通道与它那张 56 个工具的动作表 —— 具体名字见
>   [更新日志](CHANGELOG.md)；
> - 屏幕边缘的光环与指针光晕（文字条与键盘钩子保留 —— 见
>   [THIRD_PARTY.md](THIRD_PARTY.md)）；
> - 0.8.0 的四个精确点击工具与它们的原生助手（名字同样见
>   [更新日志](CHANGELOG.md)）；
> - 安装检测弹窗、一键安装、版本对齐与那个 HTTP provider 路由；
> - 那个单独发布的 provider-bundle 包（它装的是宿主现在自己就有的通道）。
>
> 0.8.x 的功能集随它们一起没了；文字条、目标门槛与 Esc 的行为不变，只是改跟新通道。

给 **DSH 官方内置的电脑控制通道**（`cua` 与 `cua_run_code`）补上「看得见 + 能喊停」这一层。

官方通道自己不画提示条，所以你无法知道桌面接管什么时候开始、什么时候结束。本插件只补
这一层，**别的什么都不做**：它从不点击、从不选窗口，也不注册任何能动手的工具 —— 它唯一
注册的工具 `computer_control_goal` 只声明横幅上要显示的目标。

## 第三方代码与致谢

本插件**不是从零写的**：Windows 图层来自一个第三方开源包。本节说明代码从哪里来、
我们改了什么、我们刻意没拿什么。

完整清单与许可证见 [THIRD_PARTY.md](THIRD_PARTY.md)。

## 运行条件

- **DSH >= 0.3.0-rc.1。** 从 0.9.0 起插件跟的是这个宿主版本自带的官方通道；更老的宿主上
  它什么也不做。
- **Windows。** 文字条由一个小的 Windows 助手进程绘制。

## 它是怎么工作的

### 文字条

宿主在 `cua/operation-submit`（`@deepseek-ai/dsh-cua`）里报出官方通道的每一个操作。
报出的内容带着操作的 `method`（`click`、`typeText`、`pressKey`、`screenshot`……）和一个
在原生请求结束时 settle 的 promise。

插件把这个 `method` 翻成动作词，显示四段：

| 段 | 来源 |
| --- | --- |
| 首段 | 宿主语言字典（或 `indicatorText` 设置） |
| 会话 | 宿主 session-title 服务报出的标题；机器标题（AgentTeams 的派发通知）永远不显示，改用会话种类 |
| 动作 | 宿主报出的那个操作的 `method` —— 是事实，不是猜的 |
| 目标 | 模型声明的目标，或用户指令的摘要 |

横幅只显示文字：更早版本画的屏幕边缘光环与指针光晕都没了。

### 横幅的语言

动作词 —— 以及整条横幅 —— 跟随用户读界面时用的语言，取值链是
`hostLocale ?? reportedLocale ?? 'en'`：

1. **宿主自己的 locale 服务只要存在就优先**（`ctx.get('locale')` →
   `getLocale()` / `getSnapshot()`）。每次画横幅前都重读一次，用户中途换语言也能跟上。
2. **浏览器半边**（`client.js`）是**兜底，不是覆盖**：它读出页面渲染用的语言
   （`ctx.locale.getSnapshot().active` / `getLocale().locale`），POST 到插件自己的路由
   （`api/__dsh_cua_indicator/locale`）。值存进单独的字段，所以它永远顶不掉宿主报的值。
3. 两边都没有时用**英文**；某种语言缺的那一个词条也回落英文。

**在 DSH 0.3.0-rc.1 上宿主没有 locale 服务**，所以实际生效的是浏览器上报这一路。
哪天宿主补上语言服务，它会自动夺回优先权 —— 不用改代码。

内置八种：`zh`、`en`、`ja`、`de`、`es`、`fr`、`pt`、`ru`。每份字典带的键完全一样 ——
官方通道的全部 31 个 operation —— 所以新操作不可能只加进一种语言。

### 目标门槛

没声明目标就去动桌面的会话会被**退回一次**，退回的错误模型能照着做：

> 先调用 computer_control_goal 声明本轮目标（不超过 24 字，说清要做什么），用户屏幕上会显示它；
> 声明之后重试这个桌面操作。

同一回合里的重试放行，所以不理会的模型绝不会被锁在桌面外面。门槛按回合计数：下一回合
重新算。只有**声明过**的目标才开门 —— 用户指令的自动摘要说的是用户要什么，不是模型
马上要做什么。

### 目标本身

目标有两个来源：

- **模型**，通过 `computer_control_goal` 工具报上来。它在报上来的那个会话里说了算，而且
  一直留到该会话结束或用户下了新指令；
- **用户**，即他最新一条指令的摘要。它是比插件更早存在的会话的兜底。

### 物理 Esc

Windows 助手盯着 Esc 键。用户按下时，插件调用宿主自己的
`agent.cancel({ kind: 'user' }, { keepInbox: true })` —— 和界面停止按钮发的是同一个调用。
正在跑的回合结束，剩下的部分不再跑。

## 设置

| 设置 | 含义 |
| --- | --- |
| `indicatorEnabled` | 显示文字条（默认 `true`） |
| `remoteIndicatorVisible` | 远程会话与录屏里可见（默认 `true`） |
| `indicatorText` | 首段文字；**留空表示用宿主语言**（默认 `''`） |
| `goalTemplate` | 目标段模板（`{goal}` 会被替换）；**留空表示用宿主语言**（默认 `''`） |
| `goalMaxChars` | 目标摘要最大字数（默认 `24`） |
| `indicatorPosition` | `top` 或 `bottom`（默认 `top`） |
| `indicatorIdleMs` | 最后一次操作后文字条停留多久（毫秒，默认 `1200`） |
| `idleMs` | 桌面安静多久算「接管结束」（毫秒，默认 `30000`） |
| `stopOnEscape` | 物理 Esc 停住这一回合（默认 `true`） |

## 目录

| 文件 | 职责 |
| --- | --- |
| `lib/index.js` | 接线层：监听 `tools/execute`、`cua/operation-submit`、`cua/operation-prepare`、`session/event` 与 `agent/disposed`；驱动 Windows 图层；读宿主语言与浏览器半边报来的语言；注册 `computer_control_goal` 工具。 |
| `lib/channel.mjs` | 纯逻辑：可见层的状态机 —— 桌面租约、动作词、横幅句子、目标门槛与 Esc。无外部依赖，普通 node 就能测。 |
| `lib/i18n.mjs` | 纯逻辑：八种语言的字典、官方操作的动作词、横幅拼装、语言归一化与给模型的提示。无外部依赖，普通 node 就能测。 |
| `lib/goal.mjs` | 纯逻辑：目标摘要、人话与机器话、问句与抱怨、会话身份、每个会话的目标状态、**门槛的判定与接线**、消息来源识别。无外部依赖，普通 node 就能测。 |
| `client.js` | 浏览器半边：读出用户正在读的语言并报给宿主半边。它不画东西，也不问用户任何事。 |
| `scripts/windows-takeover.cs` | 原生半边：文字条（一个永不抢焦点的分层窗口）与看得见物理 Esc 的键盘钩子。 |
| `tests/goal.test.mjs` | `node --test` 单元测试（目标摘要、人话与机器话、会话身份、目标门槛与接线）。 |
| `tests/i18n.test.mjs` | `node --test` 单元测试（八份字典都带齐每个操作、缺词条回落英文、横幅跟随语言）。 |
| `tests/channel.test.mjs` | `node --test` 单元测试（报出的操作变成动作词、租约的取得与释放、门槛退回一次、Esc 停住这一回合）。 |

## 测试

**不需要 `npm install`**：本插件没有运行时依赖，测试只 import 纯逻辑模块。

```powershell
node --check lib/index.js
node --check lib/channel.mjs
node --check lib/goal.mjs
node --check lib/i18n.mjs
node --test tests/
node scripts/check-package.mjs
```

`node scripts/check-package.mjs` 会打印 `npm pack` 要带上的文件清单，并在清单里出现不该有的
文件（已删通道的残留、`node_modules/`、`*.tgz`、`*.bak-*`）或少了该有的文件时报错退出。

CI（`.github/workflows/tests.yml`）在 Node 20 与 Node 22 上跑测试文件，每次推送与合并请求都跑。

贡献方式、改动规则与发版流程见 [CONTRIBUTING.md](CONTRIBUTING.md)，版本历史见
[CHANGELOG.md](CHANGELOG.md)。

## 许可证

MIT —— 见 [LICENSE](LICENSE)。图层来自上游：见 `THIRD_PARTY.md` 与 `LICENSE-THIRD-PARTY`。
