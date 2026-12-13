# 发版自检清单（0.9.0）

发版前逐项打勾。每一项都写明**怎么算过**——凭读数，不凭印象。

## 一、代码与版本

- [ ] `package.json` 的 `version` 是 **0.9.0**，且 `engines.dsh` 是 `>=0.3.0-rc.1`。
- [ ] `README.md` 顶部第一个版本块是 **0.9.0**（`tests/goal.test.mjs` 会断言 README 与
      `package.json` 一致）。
- [ ] `CHANGELOG.md` 有 0.9.0 的条目，写的是**真实发生过的改动**（含删除清单）。
- [ ] `README.md` 与 `README.zh.md` 都说清了「从 0.9.0 起只支持 DSH >= 0.3.0-rc.1」。
- [ ] `README.md` 与 `README.zh.md` 都说清了**语言从哪来**（宿主 locale 服务 → 浏览器半边
      报来的语言 → 英文回落）。

## 二、自动化

```powershell
node --test tests/          # 必须 0 fail
node scripts/check-package.mjs   # 必须 ok
```

- [ ] `node --test tests/` 全绿。
- [ ] `node scripts/check-package.mjs` 打印 `ok`，产物清单里**没有**已删通道的任何文件。
- [ ] 产物清单里有：`lib/index.js`、`lib/channel.mjs`、`lib/goal.mjs`、`lib/i18n.mjs`、
      `client.js`、`scripts/windows-takeover.cs`、`scripts/windows-takeover.ps1`、
      `cordis.patch.yml`、`LICENSE`、`README.md`、`README.zh.md`。

## 三、删除彻底性

全仓搜旧通道的记号，**必须是 0 命中**（`CHANGELOG.md` 里的历史记录除外）。记号本身写在
`CHANGELOG.md` 的 0.9.0 条目里；下面这条命令用字符组拼出它们，免得这份清单自己命中：

```powershell
git grep -n -e 'cua_driver[_]native__' -e 'cua[_]snap_' -- lib scripts tests docs README.md README.zh.md README.en.md
```

- [ ] 上面这条命令**没有输出**。
- [ ] `provider-bundle/`、`lib/provider.mjs`、`lib/snap-click.mjs`、`lib/series.mjs`、
      `scripts/windows-snap-click.*`、`locale/` 都不在了。
- [ ] `scripts/windows-takeover.cs` 里搜不到 `PointerFrame`（指针光环）与画边框的循环
      （屏幕边缘光环）。

## 四、真机（Windows，DSH >= 0.3.0-rc.1）

**这一节的每一项都要在真机上点过一遍**，单元测试代替不了。

- [ ] **插件日志出现 `mounted (idleMs=..., stopOnEscape=..., locale=...)`。**
      这是整套验收的第一道闸：`apply()` 全程走完的最后一行就是它，入口一抛错这行
      **永远不会出现**。看不到这行，下面每一项都不用验了，先看日志里的报错。
- [ ] 插件装进 profile 并重启后，日志里没有 `indicator helper startup timed out`。
- [ ] 让官方通道做一次操作（例如点一下屏幕）：横幅出现，**动作词与操作对得上**。
- [ ] 换语言：这个宿主没有 locale 服务，所以改**浏览器**语言（或宿主以后补上的语言服务），
      横幅的首段、动作词与停止提示跟着变；切回中文再验一次。
- [ ] 不声明目标就调 `cua_run_code`：调用被**退回一次**，错误里写着先调
      `computer_control_goal`；声明后重试通过。
- [ ] 按**物理 Esc**：这一回合真的停下（和界面上的停止按钮效果一样）。
- [ ] 横幅四个段都对：首段、会话、动作、目标。

> 真机的读数与**没验到的部分**写进 `docs/measurements/` 下的新记录里；没验的必须写清楚，
> 不许用「应该没问题」带过。

### 已知限制：入口没有自动化测覆盖

`lib/index.js` 是接线层，需要真宿主（`tools` / `logger` / `webServer` / `inject`）才能跑，
所以**没有任何单元测试执行过 `apply()` 本身** —— 它是否抛错、`mounted` 那行是否打出来，
只能靠上面第一条真机判据守。纯逻辑（动作词、横幅拼装、语言链取值、门槛判定、Esc 的取消
调用）都已经在 `lib/i18n.mjs` / `lib/channel.mjs` / `lib/goal.mjs` 里，并由
`tests/` 的三份文件覆盖；没被覆盖的正是「把这些逻辑接到宿主服务上」的那几十行胶水。

## 五、动手之前

- [ ] **没有改用户的 profile 配置**（`~/.dsh/profiles/*`）。要验就装进一个自己的 profile，
      不要改用户正在用的那份。
- [ ] 被删的文件是**先挪进隔离区**再消失的（能按原路径还原），不是直接删的。
- [ ] 改动跑过 CodeKG：`codekg_workflow(action="start")` → 改 → 同一个 `run_id` 的
      `action="finish"`，结论是 `ok`。

## 六、发布

- [ ] 版本号、CHANGELOG、README 三处一致。
- [ ] `npm pack --dry-run --json` 的清单看过一遍。
- [ ] **发布是不可逆的对外动作**：`npm publish` 之前拿到用户明确点头。
- [ ] 发完打 `v<version>` tag，并把这一版写进 `CHANGELOG.md`。
