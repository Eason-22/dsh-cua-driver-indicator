# dsh-cua-driver-indicator

English | [中文](README.zh.md)

> **0.9.0: one channel, four things the official channel does not do**
>
> **From 0.9.0 this plugin only supports DSH >= 0.3.0-rc.1.** It follows exactly
> one channel: DSH's official built-in "automatic computer operation" channel —
> the `cua` tool and the `cua_run_code` program tool of `@deepseek-ai/dsh-cua`.
> On an older host the plugin does nothing at all.
>
> The plugin still adds **no desktop operation of its own**. It never clicks,
> never selects a window, never sends a keystroke. It only makes the official
> channel visible, in the four things the official channel does not do:
>
> 1. **The screen text bar.** The host announces every operation in
>    `cua/operation-submit`; the plugin turns the operation's `method` into an
>    action word and shows
>    `DSH 正在控制电脑 · 会话《<session title>》 · <action> · 目标：<goal>`.
>    The session part names who is driving the desktop, the action part names
>    what the running official operation is doing, the goal part names what the
>    session is for.
> 2. **The action word follows the language the user reads.** The host's own
>    locale service wins whenever it exists; when the host has none, the browser
>    half reads the locale it can see and reports it over the plugin's own
>    route. Eight languages ship (`zh`/`en`/`ja`/`de`/`es`/`fr`/`pt`/`ru`); a key
>    a language lacks falls back to **English**. On DSH 0.3.0-rc.1 the host has
>    no locale service, so the browser's report is the source in practice.
> 3. **The goal gate.** A session that drives the desktop without declaring a
>    goal is sent back **once**, with an error it can act on; the retry inside
>    the same turn is let through. The gate is soft on purpose: it teaches the
>    model to announce itself without ever locking a session out of the desktop.
> 4. **The physical Escape.** It becomes a real stop: the host's own
>    `agent.cancel({ kind: 'user' }, { keepInbox: true })` — exactly what the
>    stop button in the UI does. The whole turn ends, not just the next call.
>
> **What was removed in 0.9.0** (the old channel is gone for good):
>
> - the old native-driver channel and its 56-tool action table — the exact
>   names are in the [changelog](CHANGELOG.md);
> - the screen-edge glow and the pointer halo (the banner and the keyboard hook
>   stay — see [THIRD_PARTY.md](THIRD_PARTY.md));
> - the four precision click tools of 0.8.0 and their native helper (again, the
>   names are in the [changelog](CHANGELOG.md));
> - the install-detection popup, the one-click install, the version alignment
>   and the HTTP provider route;
> - the separately published provider-bundle package (it installed a channel
>   the host now ships itself).
>
> The 0.8.x feature set is gone with them; the banner, the goal gate and the
> Escape keep their behaviour and follow the new channel.

Adds the "you can see it, and you can stop it" layer on top of **DSH's official
built-in computer-control channel** (the `cua` and `cua_run_code` tools).

The official channel draws no banner of its own, so you cannot tell when the
desktop control starts or stops. This plugin supplies exactly that layer and
**nothing else**: it never clicks, never selects a window, and registers no tool
that can act on the desktop — the one tool it does register,
`computer_control_goal`, only declares the goal that the banner shows.

## Third-party code and credits

This plugin is **not written from scratch**: the Windows picture layer comes from a
third-party open-source package. This section says where that code came from, what we
changed, and what we deliberately left behind.

See [THIRD_PARTY.md](THIRD_PARTY.md) for the full list and the licence.

## Requirements

- **DSH >= 0.3.0-rc.1.** From 0.9.0 the plugin follows the official channel
  that this host version ships; on an older host it does nothing.
- **Windows.** The banner is drawn by a small Windows helper.

## How it works

### The banner

The host announces every operation of the official channel in
`cua/operation-submit` (`@deepseek-ai/dsh-cua`). The payload carries the
`method` of the operation (`click`, `typeText`, `pressKey`, `screenshot`, …)
and the promise that settles when the native request is done.

The plugin turns that `method` into an action word and shows four segments:

| Segment | Where it comes from |
| --- | --- |
| head | the dictionary of the host's language (or the `indicatorText` setting) |
| session | the title the host's session-title service reports; a machine title (an AgentTeams dispatch notice) is never shown, the session kind names it instead |
| action | the `method` of the operation the host announced — a fact, never a guess |
| goal | the goal the model declared, or the summary of the user's instruction |

The banner shows nothing but the text: the screen-edge glow and the pointer
halo that earlier versions drew are gone.

### The language of the banner

The action word — and the whole banner — follow the language the user reads the
app in, resolved as `hostLocale ?? reportedLocale ?? 'en'`:

1. **The host's own locale service** wins whenever it exists
   (`ctx.get('locale')` → `getLocale()` / `getSnapshot()`). It is re-read
   before every draw, so a language the user changes mid-session is picked up.
2. **The browser half** (`client.js`) is the fallback, not an override: it reads
   the locale the page renders (`ctx.locale.getSnapshot().active` /
   `getLocale().locale`) and POSTs it to the plugin's own route
   (`/api/__dsh_cua_indicator/locale`). The value lands in its own field, so it
   can never replace what the host reported.
3. **English** when neither answers, and for a single word a language lacks.

**On DSH 0.3.0-rc.1 the host has no locale service**, so in practice the
browser's report is what the banner follows. If a later host adds one, it takes
over automatically — no code change.

Eight languages ship: `zh`, `en`, `ja`, `de`, `es`, `fr`, `pt`, `ru`. Every
dictionary carries the same 31 keys — every operation of the official channel —
so a new operation cannot be added to one language only.

### The goal gate

A session that drives the desktop without having declared a goal is sent back
**once**, with an error it can act on:

> Call `computer_control_goal` first and state this round's goal (at most 24
> characters, say what you are about to do); the user sees it on their screen.
> Then retry this desktop call.

The retry inside the same turn is let through, so a model that ignores the
request is never locked out. The gate counts per turn: the next turn counts
again. Only a **declared** goal opens the gate — the automatic summary of the
user's instruction says what the user asked for, not what the model is about to
do.

### The goal itself

The goal comes from two sources:

- **the model**, through the `computer_control_goal` tool. It wins for the
  session it was reported in, and it stays until that session ends or a new
  instruction arrives;
- **the user**, as the summary of their latest instruction. It is the baseline
  for a session that predates this plugin.

### The physical Escape

The Windows helper watches for the Escape key. When the user presses it, the
plugin calls the host's own
`agent.cancel({ kind: 'user' }, { keepInbox: true })` — the same call the stop
button in the UI makes. The running turn ends; the rest of it is not run.

## Settings

| Setting | Meaning |
| --- | --- |
| `indicatorEnabled` | show the banner (default `true`) |
| `remoteIndicatorVisible` | the banner is visible in remote sessions and recordings (default `true`) |
| `indicatorText` | the head segment; **empty means the host's language** (default `''`) |
| `goalTemplate` | the goal segment template (`{goal}` is replaced); **empty means the host's language** (default `''`) |
| `goalMaxChars` | the length of a goal summary (default `24`) |
| `indicatorPosition` | `top` or `bottom` (default `top`) |
| `indicatorIdleMs` | how long the banner stays after the last operation, in ms (default `1200`) |
| `idleMs` | how long a quiet desktop counts as "the control is over", in ms (default `30000`) |
| `stopOnEscape` | the physical Escape stops the turn (default `true`) |

## Layout

| File | Responsibility |
| --- | --- |
| `lib/index.js` | The wiring: listens to `tools/execute`, `cua/operation-submit`, `cua/operation-prepare`, `session/event` and `agent/disposed`; drives the Windows picture layer; reads the host's locale and the browser half's report; registers the `computer_control_goal` tool. |
| `lib/channel.mjs` | Pure logic: the state machine of the visibility layer — the desktop lease, the action word, the banner sentence, the goal gate and the Escape. Import-free, so plain node can test it. |
| `lib/i18n.mjs` | Pure logic: the dictionaries of the eight languages, the action words of the official operations, the banner assembly, the locale normalization and the message the model gets. Import-free, so plain node can test it. |
| `lib/goal.mjs` | Pure logic: goal summaries, human-vs-machine text, questions and complaints, the session identity, the per-session goal state, **the gate decision and its wiring**, and message-source detection. Import-free, so plain node can test it. |
| `client.js` | The browser half: reads the locale the user is reading and reports it to the host half. It draws nothing and asks nothing. |
| `scripts/windows-takeover.cs` | The native half: the banner (a layered window that never takes the focus) and the keyboard hook that sees the physical Escape. |
| `tests/goal.test.mjs` | `node --test` unit tests (goal summaries, human-vs-machine text, the session identity, the goal gate and its wiring). |
| `tests/i18n.test.mjs` | `node --test` unit tests (the eight dictionaries carry every operation, a missing key falls back to English, the banner follows the language). |
| `tests/channel.test.mjs` | `node --test` unit tests (an announced operation becomes the action word, the lease is taken and released, the gate sends a call back once, the Escape cancels the turn). |

## Tests

There is **no `npm install` step**: the plugin has no runtime dependencies and the tests import
the pure logic modules only.

```powershell
node --check lib/index.js
node --check lib/channel.mjs
node --check lib/goal.mjs
node --check lib/i18n.mjs
node --test tests/
node scripts/check-package.mjs
```

`node scripts/check-package.mjs` prints the file list `npm pack` would ship and
fails when the tarball holds a file it must not (a leftover of the deleted
channel, `node_modules/`, a `*.tgz`, a `*.bak-*`) or misses one it must.

CI (`.github/workflows/tests.yml`) runs the test files on Node 20 and on Node 22 for
every push and pull request.

Contributions, the change rules and the release flow are in
[CONTRIBUTING.md](CONTRIBUTING.md); the version history is in [CHANGELOG.md](CHANGELOG.md).

## Verification

The live readings of 0.9.0 are in
[docs/measurements/2026-12-13-0.9.0-live.md](docs/measurements/2026-12-13-0.9.0-live.md); the
static readings taken before the channel switch are in
[docs/measurements/2026-12-13-0.9.0.md](docs/measurements/2026-12-13-0.9.0.md). This section
states the conclusions only; the records hold the raw readings.

- Verified on the live host: the plugin loads (`active`), the goal gate bounces
  `cua_run_code` once when no goal was declared, the four-part banner and its
  `Esc 停止` hint are visible, and the banner follows the session that holds the
  desktop.
- Not yet verified: the physical Escape end to end, the English UI, and a separate
  web instance. The record's limitations section names them.

## License

MIT — see [LICENSE](LICENSE). The picture layer comes from upstream: see `THIRD_PARTY.md` and
`LICENSE-THIRD-PARTY`.
