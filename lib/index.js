/**
 * Takeover indicator for DSH's official built-in computer-control channel.
 *
 * From 0.9.0 this plugin follows ONE channel: the official "automatic
 * computer operation" channel of DSH >= 0.3.0-rc.1 — the `cua` tool and the
 * `cua_run_code` program tool of `@deepseek-ai/dsh-cua`. It adds no desktop
 * operation of its own and sends no input; it only makes that channel
 * visible, in the four things the official channel does not do:
 *
 *   1. The screen text bar. The host announces every operation in
 *      `cua/operation-submit`; the plugin turns the operation's `method` into
 *      an action word and shows
 *      `DSH 正在控制电脑 · 会话《<会话标题>》· <动作> · 目标：<目标>`.
 *      The session part names who is driving the desktop, the action part
 *      names what the running official operation is doing, and the goal part
 *      names what the session is for.
 *   2. The action word follows the host's language. The host's own locale
 *      service is asked first; when the host has none, the browser half
 *      reads the locale it can see and reports it. Eight languages ship
 *      (zh/en/ja/de/es/fr/pt/ru); a key a language lacks falls back to
 *      English.
 *   3. The goal gate. A session that never declared a goal is sent back
 *      once, with an error it can act on; the retry inside the same turn is
 *      let through. The gate is soft on purpose — it teaches the model to
 *      announce itself without ever locking a session out of the desktop.
 *   4. The physical Escape. It becomes a real stop: the host's own
 *      `agent.cancel({ kind: 'user' }, { keepInbox: true })` — exactly what
 *      the stop button in the UI does.
 *
 * The wording and the language live in `lib/i18n.mjs`, the state machine in
 * `lib/channel.mjs`, and the goal rules in `lib/goal.mjs`. This file is the
 * wiring: it connects the host's events to that state machine and the state
 * machine to the screen helper.
 */

import Schema from '@deepseek-ai/schemastery';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  GoalStore,
  backfillGoalFrom,
  execTurn,
  extractUserText,
  gateStateKey,
  goalStoreKey,
  isHumanInstruction,
  shouldRescanHistory,
  summarizeGoal,
  summarizeHumanGoal,
} from './goal.mjs';
import { ChannelIndicator, isDesktopTool } from './channel.mjs';
import { FALLBACK_LOCALE, escHintFor, goalRequiredMessage, normalizeLocale } from './i18n.mjs';

const helperScript = fileURLToPath(new URL('../scripts/windows-takeover.ps1', import.meta.url));

/**
 * The route the browser half reports the host's language through.
 *
 * The plugin registers this path under `/api/`, but `/api/` is a CHOICE, not a
 * host restriction: plugin routes are matched against the request's URL path
 * (`kind: 'exact'` or `kind: 'prefix'`), so a plugin may mount anywhere. Other
 * plugins in this workspace mount outside `/api/` too. `/api/` is used here
 * because it is a namespace the plugin can call its own.
 *
 * `client.js` names the same path without the leading slash, so the page
 * resolves it against the application root and arrives at the same URL.
 */
const LOCALE_ROUTE_PATH = '/api/__dsh_cua_indicator/locale';

export const name = 'cua-driver-indicator';
export const inject = ['tools'];
export const Config = Schema.object({
  indicatorEnabled: Schema.boolean().default(true).description('显示提示条 / Show the text bar'),
  remoteIndicatorVisible: Schema.boolean().default(true).description('远程与录屏可见 / Visible in remote sessions and recordings'),
  indicatorText: Schema.string().default('').description('横幅首段文字，留空则用宿主语言 / Banner head text; empty means the host language'),
  goalTemplate: Schema.string().default('').description('目标段模板，留空则用宿主语言 / Goal segment template; empty means the host language'),
  goalMaxChars: Schema.number().default(24).description('目标摘要最大字数 / Goal summary max chars'),
  indicatorPosition: Schema.union([Schema.const('top'), Schema.const('bottom')]).default('top').description('提示位置 / Banner position'),
  indicatorIdleMs: Schema.number().default(1200).description('结束后隐藏延时（毫秒，200–3000） / Hide delay'),
  idleMs: Schema.number().default(30000).description('空闲多久视为控制结束（毫秒） / Idle lease'),
  stopOnEscape: Schema.boolean().default(true).description('Esc 立即停止本回合的桌面操作 / Esc stops the running turn'),
});

/** Live config values may arrive as Schemastery references. */
const read = (value) => (value && typeof value.get === 'function' ? value.get() : value);

/** A goal summary needs room to say something; below four characters it is noise. */
const goalLimit = (value) => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return 24;
  return Math.max(4, Math.floor(parsed));
};

export function apply(ctx, config) {
  const settings = {
    indicatorEnabled: read(config.indicatorEnabled) !== false,
    remoteIndicatorVisible: read(config.remoteIndicatorVisible) !== false,
    indicatorText: String(read(config.indicatorText) ?? '').trim(),
    goalTemplate: String(read(config.goalTemplate) ?? '').trim(),
    goalMaxChars: goalLimit(read(config.goalMaxChars)),
    indicatorPosition: read(config.indicatorPosition) === 'bottom' ? 'bottom' : 'top',
    indicatorIdleMs: Math.max(200, Math.min(3000, Number(read(config.indicatorIdleMs)) || 1200)),
    idleMs: Math.max(1000, Number(read(config.idleMs)) || 30000),
    stopOnEscape: read(config.stopOnEscape) !== false,
  };

  const logger = ctx.logger;
  const info = (message) => { logger.info(`[cua-indicator] ${message}`); };
  const warn = (message) => { logger.warn(`[cua-indicator] ${message}`); };
  const describeError = (error) => (error instanceof Error ? error.message : String(error));

  // ---------------------------------------------------------------------
  // The state of the indicator.
  // ---------------------------------------------------------------------

  /**
   * The language the host's own locale service reports, or null.
   *
   * This is the FIRST source and it is remembered apart from the browser's
   * report on purpose: the host decides what language the user reads the app
   * in, so a report from the page must never be able to override it. It is
   * re-read whenever the banner is refreshed, so a language the user changes
   * while the desktop is controlled is picked up.
   */
  let hostLocale = null;
  /**
   * The language the browser half reported, or null.
   *
   * The FALLBACK source: the page always knows the language it renders, which
   * is the only source on a host whose locale service does not exist.
   */
  let reportedLocale = null;
  /** The goals of the sessions. */
  const goals = new GoalStore();
  /** The gate state, by the key the gate itself writes. */
  const gateStates = new Map();
  /** The history length already scanned, by session id. */
  const scanned = new Map();
  /** Whether the banner is on the screen right now. */
  let shown = false;
  /** Whether the helper is paused by a stop request. */
  let helperPaused = false;
  /** The last text the helper was told about. */
  let lastSentText = '';
  /** The helper process, while it runs. */
  let child = null;
  /** The helper startup promise, while it is starting. */
  let starting = null;
  /** Pending helper calls, by their id. */
  const waiters = new Map();
  /** The id of the next helper call. */
  let nextId = 0;
  /** Whether the plugin is shutting down. */
  let closed = false;
  /** The stdout buffer of the helper, filled between reads. */
  let helperBuffer = '';
  /**
   * The name of the event the helper raises when the user presses Escape.
   *
   * It carries a random suffix so two DSH processes on one machine never
   * share a stop event: a stop is meant for the window that asked for it.
   */
  const cancelEvent = `dsh-cua-indicator-${randomUUID()}`;

  const indicator = new ChannelIndicator({
    goals,
    gateStates,
    locale: () => currentLocale(),
    sessionTitle: (session) => sessionTitleOf(session),
    goalMaxChars: settings.goalMaxChars,
    head: settings.indicatorText,
    goalTemplate: settings.goalTemplate,
    idleMs: settings.idleMs,
  });

  /**
   * A host service by name.
   *
   * A service can be reached two ways: through the context's own lookup
   * (`ctx.get('agents')`) or as a property of the context (`ctx.agents`).
   * Which one works depends on the host, so both are tried.
   *
   * @param {string} name the service name
   * @returns {unknown} the service, or null
   */
  function service(name) {
    try {
      const found = ctx?.get?.(name);
      if (found) return found;
    } catch {
      // This host does not have that service; the property is the next try.
    }
    return ctx?.[name] ?? null;
  }

  /**
   * The language the host's own locale service reports, if it has one.
   *
   * The service is optional and its shape differs between hosts, so every
   * reading is defensive: a host that cannot answer leaves the remembered
   * value alone.
   *
   * @returns {string|null} a supported locale id, or null
   */
  function readHostLocale() {
    const found = service('locale');
    if (!found || typeof found !== 'object') return null;
    for (const method of ['getLocale', 'getSnapshot']) {
      if (typeof found[method] !== 'function') continue;
      try {
        const snapshot = found[method]();
        const active = snapshot?.active ?? snapshot?.locale ?? snapshot?.id ?? snapshot;
        const normalized = normalizeLocale(active);
        if (normalized !== null) return normalized;
      } catch {
        // A language is a nicety: a host that cannot answer must not break
        // the banner, so the last known language stays.
      }
    }
    // Some hosts expose the language as a plain property.
    const direct = normalizeLocale(found.locale);
    if (direct !== null) return direct;
    return null;
  }

  /**
   * Refresh the language the host reports.
   *
   * It is called whenever the banner is about to be drawn, so a language the
   * user changed while the desktop was under control is picked up. A host
   * that has no locale service leaves the field at null, which is what lets
   * the browser's report be the source.
   */
  function refreshHostLocale() {
    const found = readHostLocale();
    if (found === null) return;
    hostLocale = found;
  }

  /**
   * The language the banner is written in, in priority order.
   *
   * 1. what the host's own locale service says (the app's language);
   * 2. what the browser half reported (the page's language);
   * 3. English.
   *
   * The order is the point: the host decides, the page only answers when the
   * host cannot, and English is the last resort.
   *
   * @returns {string} a supported locale id
   */
  function currentLocale() {
    return hostLocale ?? reportedLocale ?? FALLBACK_LOCALE;
  }

  /**
   * The real title of a session, read from the host's session-title service.
   *
   * The service is optional: a host without one falls back to the kind of
   * the session. It is read per banner and never cached, because a session
   * may be renamed while it drives the desktop.
   *
   * @param {unknown} session the host session
   * @returns {string|null} null when the host has no title for it
   */
  function sessionTitleOf(session) {
    if (!session) return null;
    const found = service('sessionTitle');
    if (!found || typeof found.get !== 'function') return null;
    try {
      const snapshot = found.get(session);
      const title = snapshot?.title;
      return typeof title === 'string' ? title : null;
    } catch {
      // A title is a nicety: a host that cannot answer must not break the
      // banner, so the session kind names it instead.
      return null;
    }
  }

  /**
   * The live host agent of a session.
   *
   * @param {unknown} sessionId
   * @returns {unknown} the agent, or null
   */
  function agentOf(sessionId) {
    const agents = service('agents');
    if (!agents || typeof agents.get !== 'function') return null;
    try {
      return agents.get(sessionId) ?? null;
    } catch {
      return null;
    }
  }

  /**
   * The live host session of an id, with the agent that drives it.
   *
   * @param {unknown} sessionId
   * @returns {{session: unknown, agent: unknown}|null}
   */
  function resolveSession(sessionId) {
    if (typeof sessionId !== 'string' || sessionId === '') return null;
    const agent = agentOf(sessionId);
    const session = agent?.session ?? null;
    if (session === null) return null;
    return { session, agent };
  }

  /**
   * The error the model gets when it touches the desktop without a goal.
   * @returns {Error}
   */
  function goalRequiredError() {
    return new Error(goalRequiredMessage(currentLocale(), settings.goalMaxChars));
  }

  /**
   * The history length of a session, or null when it cannot be read.
   * @param {unknown} session
   * @returns {number|null}
   */
  function sessionLength(session) {
    const events = session?.events;
    if (!events || typeof events.length !== 'number') return null;
    return events.length;
  }

  /**
   * Fill in the goal of a session that predates this plugin.
   *
   * A session without a recorded goal has no baseline, so its history
   * supplies one before the banner is drawn. The scan is repeated only when
   * the history grew, because an unchanged history yields the same answer.
   *
   * @param {unknown} session
   */
  function backfillGoal(session) {
    const sessionId = session?.id;
    if (typeof sessionId !== 'string' || sessionId === '') return;
    const currentLength = sessionLength(session);
    if (!shouldRescanHistory(scanned.get(sessionId), currentLength)) return;
    if (goals.forSession(sessionId) !== null) {
      // The session already has a goal: the history would not replace it.
      scanned.set(sessionId, currentLength ?? -1);
      return;
    }
    const found = backfillGoalFrom(goals, sessionId, session?.events, settings.goalMaxChars);
    if (found === null) return;
    // A history whose length cannot be measured is remembered as "scanned":
    // it would yield the same answer the next time, so it is not scanned again.
    scanned.set(sessionId, currentLength ?? -1);
  }

  // ---------------------------------------------------------------------
  // The screen helper.
  // ---------------------------------------------------------------------

  /**
   * Start the helper that draws the banner and watches for Escape.
   * @returns {Promise<void>}
   */
  function startHelper() {
    if (child !== null) return Promise.resolve();
    if (starting !== null) return starting;
    starting = new Promise((resolve, reject) => {
      let ready = false;
      const args = [
        '-NoLogo', '-NoProfile', '-NonInteractive', '-STA', '-ExecutionPolicy', 'Bypass',
        '-File', helperScript, '-CancelEvent', cancelEvent,
      ];
      const proc = spawn('powershell.exe', args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
      child = proc;
      proc.stdout.setEncoding('utf8');
      proc.stderr.setEncoding('utf8');
      const deadline = setTimeout(() => {
        if (ready) return;
        reject(new Error('indicator helper startup timed out'));
        proc.kill();
      }, 20000);
      proc.stdout.on('data', (chunk) => {
        helperBuffer += chunk;
        for (;;) {
          const at = helperBuffer.indexOf('\n');
          if (at < 0) break;
          const line = helperBuffer.slice(0, at).trim();
          helperBuffer = helperBuffer.slice(at + 1);
          if (line === '') continue;
          let message;
          try { message = JSON.parse(line); } catch { continue; }
          if (message.kind === 'ready') {
            ready = true;
            clearTimeout(deadline);
            resolve();
          } else if (message.kind === 'stopped') {
            onStopRequest();
          } else {
            const pending = waiters.get(message.id);
            if (!pending) continue;
            clearTimeout(pending.timer);
            waiters.delete(message.id);
            if (message.ok) pending.resolve(message);
            else pending.reject(new Error(message.error));
          }
        }
      });
      const died = (error) => {
        clearTimeout(deadline);
        if (child === proc) child = null;
        shown = false;
        helperPaused = false;
        const failure = error ?? new Error('indicator helper exited');
        if (!ready) reject(failure);
        for (const [, pending] of waiters) { clearTimeout(pending.timer); pending.reject(failure); }
        waiters.clear();
      };
      proc.once('error', died);
      proc.once('exit', () => died());
      proc.stdin.on('error', () => {});
    }).finally(() => { starting = null; });
    return starting;
  }

  /**
   * Send one command to the helper.
   *
   * @param {string} command the command name
   * @param {object} [params] the command parameters
   * @returns {Promise<object>}
   */
  async function helperCommand(command, params = {}) {
    if (closed) throw new Error('the indicator is shutting down');
    await startHelper();
    const id = ++nextId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        waiters.delete(id);
        reject(new Error(`indicator ${command} timed out`));
      }, 5000);
      waiters.set(id, { resolve, reject, timer });
      child.stdin.write(JSON.stringify({ ...params, id, command }) + '\n', (error) => {
        if (error) { clearTimeout(timer); waiters.delete(id); reject(error); }
      });
    });
  }

  /** Show or hide the indicator to match the live turn. */
  async function syncShow() {
    // The banner must not stay on the screen forever after the last
    // operation: a quiet desktop ends the lease, and the "no lease" branch
    // below hides the banner.
    indicator.expireLease();
    // The language can change while the desktop is under control, so the host
    // is asked again before every draw rather than once at mount.
    refreshHostLocale();
    const want = indicator.leaseSessionId !== null;
    if (want && helperPaused) {
      // The helper refuses `begin` while it is paused; lifting the stop first
      // also guarantees the banner is not left over from a stopped turn.
      helperPaused = false;
      await helperCommand('resume');
    }
    if (!want) {
      if (shown) {
        shown = false;
        await helperCommand('end');
      }
      return;
    }
    const text = indicator.text();
    if (!shown || text !== lastSentText) {
      shown = true;
      await helperCommand('begin', {
        indicatorEnabled: settings.indicatorEnabled,
        remoteIndicatorVisible: settings.remoteIndicatorVisible,
        indicatorText: text,
        indicatorHint: escHintFor(currentLocale()),
        indicatorPosition: settings.indicatorPosition,
        indicatorIdleMs: settings.indicatorIdleMs,
        // Remote-control software and input remappers mark the user's own
        // keystrokes as injected. Accepting injected stops is the only way a
        // physical Escape is seen there.
        allowInjectedStop: true,
        stopShortcut: '',
      });
      lastSentText = text;
    }
  }

  /**
   * The user pressed Escape: stop the whole turn.
   *
   * The host's own `agent.cancel({ kind: 'user' }, { keepInbox: true })` is
   * the stop button of the UI, so the banner's Escape does exactly what that
   * button does: the running turn ends and the rest of it is not run.
   */
  function onStopRequest() {
    shown = false;
    helperPaused = true;
    if (!settings.stopOnEscape) {
      info('Escape was pressed but stopOnEscape is switched off');
      return;
    }
    if (!indicator.requestStop()) {
      info('Escape was pressed but no agent holds the desktop');
      return;
    }
    info('stopped by Escape: the running turn was cancelled');
  }

  // ---------------------------------------------------------------------
  // The official channel.
  // ---------------------------------------------------------------------

  /**
   * The host announced one operation of the official channel.
   *
   * The action word comes from the operation's method, so the banner always
   * says what is really running. The event's `finished` promise settles when
   * the native request is done: that is where the action word goes back to
   * the language's generic word.
   *
   * @param {object} event the `cua/operation-submit` payload
   */
  function onOperationSubmit(event) {
    indicator.operationSubmitted(event, resolveSession);
    syncShow().catch(warn);
    const finished = event?.finished;
    if (!finished || typeof finished.then !== 'function') return;
    const done = () => {
      indicator.operationFinished();
      syncShow().catch(warn);
    };
    finished.then(done, done);
  }

  /**
   * The host prepared one operation of the official channel.
   *
   * The prepare event names the operation before it is submitted. It does not
   * change the action word — the submit event says what the operation does —
   * but it is the second place the host announces an operation, so it keeps
   * the lease alive when a submit was missed.
   *
   * @param {object} event the `cua/operation-prepare` payload
   */
  function onOperationPrepare(event) {
    indicator.operationPrepared(event, resolveSession);
    syncShow().catch(warn);
  }

  /**
   * The gate in front of the official channel's tools.
   *
   * The official channel is entered through two tools: `cua` performs one
   * operation, `cua_run_code` runs a program that dispatches them. A call of
   * either kind is a desktop call.
   */
  ctx.on('tools/execute', async (exec, next) => {
    if (!isDesktopTool(exec?.name)) return next();
    if (exec?.signal?.aborted) return next();
    const session = exec.agent?.session;
    const turn = execTurn(exec);
    if (!session) return next();

    // The gate runs before the lease is taken, so a blocked call holds
    // nothing and leaves the desktop free for everybody else.
    const gateError = indicator.goalGate({
      session,
      agentId: exec.agent?.id,
      turn,
      toolName: exec.name,
      message: goalRequiredMessage(currentLocale(), settings.goalMaxChars),
    });
    if (gateError !== null) throw gateError;

    // A session that predates this plugin has no recorded goal yet, so its
    // history supplies one before the banner is drawn.
    backfillGoal(session);
    try {
      return await next();
    } finally {
      syncShow().catch(warn);
    }
  }, { global: true });

  ctx.on('cua/operation-submit', (event) => {
    onOperationSubmit(event);
  }, { global: true });

  ctx.on('cua/operation-prepare', (event) => {
    onOperationPrepare(event);
  }, { global: true });

  ctx.on('session/event', (session, event) => {
    const type = event?.type;
    if (type === 'user/message') {
      // Only a human instruction is the baseline goal. The same event also
      // carries injected context (runtime-context snapshots, working
      // directory, tool registry, cron notices, goal continuations, ...);
      // summarizing one of those would show an environment snapshot in the
      // banner and would clear the goal the model reported.
      if (!isHumanInstruction(event.data)) return;
      const text = extractUserText(event.data);
      const summary = summarizeHumanGoal(text, settings.goalMaxChars);
      if (summary === null) return;
      // A new instruction means a new task: it replaces the goal the model
      // reported, which described the previous one.
      goals.setAutoGoal(session?.id, summary);
      syncShow().catch(warn);
      return;
    }
    if (type !== 'turn/end') return;
    // The goal the model reported describes the work of the session, not of
    // one turn, so it survives the turn that reported it. The gate counts
    // per turn, so the next turn starts over — the indicator forgets the
    // gate state under the very key the gate wrote it under.
    indicator.turnEnded(session?.id);
    syncShow().catch(warn);
  }, { global: true });

  // The host process is long-lived: drop the goal bucket of a session that is
  // gone, so the store does not grow with every session ever opened.
  ctx.on('agent/disposed', (payload) => {
    const agentId = payload?.agent?.id;
    const sessionId = payload?.agent?.session?.id;
    for (const id of [agentId, sessionId]) {
      if (typeof id !== 'string' || id === '') continue;
      goals.delete(id);
      scanned.delete(id);
      gateStates.delete(gateStateKey(sessionId, agentId));
    }
    indicator.sessionGone(sessionId);
    syncShow().catch(warn);
  }, { global: true });

  ctx.effect(() => {
    ctx.tools.register({
      name: 'computer_control_goal',
      description:
        '声明当前桌面操作目标，提示条会显示成「DSH 正在控制电脑 · 会话《…》· 正在点击 · 目标：目标」。'
        + '动桌面前必须先调用它：没声明目标时第一次桌面调用会被退回，声明后重试即可。'
        + '目标会一直保留，直到你换目标或用户下了新指令。',
      parameters: {
        type: 'object',
        properties: {
          goal: { type: 'string', description: `当前目标的一句话，≤${settings.goalMaxChars}字（超出自动截断）` },
        },
        required: ['goal'],
        additionalProperties: false,
      },
      output: {
        schema: { type: 'string' },
        render(_args, value) {
          return [{ type: 'text', text: String(value) }];
        },
      },
      execute(args, exec) {
        const raw = args?.goal;
        if (typeof raw !== 'string') throw new Error('goal 必须是字符串');
        const summary = summarizeGoal(raw, settings.goalMaxChars);
        if (!summary) throw new Error('goal 不能为空');
        // The goal is stored under the id of the session, because that is
        // the key the banner reads it under. The id of the agent is only the
        // fallback for a host that does not name the session at all.
        const sessionId = goalStoreKey(exec?.agent?.session?.id, exec?.agent?.id);
        goals.setModelGoal(sessionId, summary);
        syncShow().catch(warn);
        return `已记录当前桌面操作目标：${summary}`;
      },
    });
  });

  const timer = setInterval(() => { if (!closed) syncShow().catch(warn); }, 1000);
  timer.unref?.();

  ctx.effect(() => () => {
    closed = true;
    clearInterval(timer);
    const proc = child;
    child = null;
    if (proc === null) return;
    try { proc.stdin.write(JSON.stringify({ id: ++nextId, command: 'close' }) + '\n'); } catch { /* already gone */ }
    const force = setTimeout(() => { if (proc.exitCode === null) proc.kill(); }, 1000);
    force.unref?.();
  });

  // ---------------------------------------------------------------------
  // The language of the banner.
  // ---------------------------------------------------------------------
  //
  // The host's own locale service is the first source. When the host has
  // none, the browser half reads the locale it can see and reports it
  // through this plugin's route.

  const localeRoute = {
    kind: 'exact',
    path: LOCALE_ROUTE_PATH,
    handler: (req, res) => {
      const remote = req && req.socket ? req.socket.remoteAddress : undefined;
      const loopback = remote === undefined
        || remote === '127.0.0.1'
        || remote === '::1'
        || remote === '::ffff:127.0.0.1';
      const answer = (body, status = 200) => {
        res.statusCode = status;
        res.setHeader('content-type', 'application/json; charset=utf-8');
        res.setHeader('cache-control', 'no-store');
        res.end(JSON.stringify(body));
      };
      if (!loopback) {
        answer({ ok: false, error: 'loopback-only' }, 403);
        return;
      }
      if (req && req.method && req.method !== 'POST') {
        res.setHeader('allow', 'POST');
        answer({ ok: false, error: 'method-not-allowed' }, 405);
        return;
      }
      let body = '';
      req.on('data', (chunk) => { body += String(chunk ?? ''); });
      req.on('end', () => {
        let payload = {};
        try {
          const parsed = JSON.parse(body.trim() === '' ? '{}' : body);
          if (parsed && typeof parsed === 'object') payload = parsed;
        } catch {
          answer({ ok: false, error: 'bad-json' }, 400);
          return;
        }
        const reported = normalizeLocale(payload.locale);
        if (reported === null) {
          answer({ ok: false, error: 'unknown-locale' }, 400);
          return;
        }
        // The page's language is the FALLBACK, never an override: it is stored
        // in its own field, so a host that does report a language keeps it.
        reportedLocale = reported;
        syncShow().catch(warn);
        answer({ ok: true, locale: currentLocale() });
      });
      req.on('error', () => { answer({ ok: false, error: 'request-failed' }, 500); });
    },
  };

  const injectServices = ctx?.inject;
  if (typeof injectServices !== 'function') {
    warn('the host context has no inject: the language route is not registered');
  } else {
    try {
      injectServices.call(ctx, ['webServer'], (tctx) => {
        try {
          const server = tctx?.webServer ?? null;
          if (!server || typeof server.register !== 'function') {
            warn('no web server on this host: the language is never reported');
            return;
          }
          const unregister = server.register(localeRoute);
          if (typeof unregister === 'function' && typeof tctx?.effect === 'function') {
            tctx.effect(() => () => {
              try { unregister(); } catch { /* a failed unregister must not break the unload */ }
            }, 'dsh-cua-driver-indicator: locale route');
          }
          info(`the language route is registered (${LOCALE_ROUTE_PATH})`);
        } catch (error) {
          warn(`the language route was refused: ${describeError(error)}`);
        }
      });
    } catch (error) {
      warn(`the language route could not be scheduled: ${describeError(error)}`);
    }
  }

  // The host's own locale service, if it has one, answers right away.
  refreshHostLocale();
  if (hostLocale !== null) {
    info(`the host locale is ${hostLocale}`);
  } else {
    info('this host has no locale service: the browser report is the language source');
  }

  info(`mounted (idleMs=${settings.idleMs}, stopOnEscape=${settings.stopOnEscape}, locale=${currentLocale()})`);
}
