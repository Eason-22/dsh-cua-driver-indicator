/**
 * The visibility layer of DSH's official computer-control channel.
 *
 * Pure logic on purpose: no DSH services, no timers, no child process and no
 * import of a host SDK package, so plain node can import this file and the
 * tests can drive it directly.
 *
 * What the official channel does NOT do is what this file adds:
 *
 *   - it says what is happening right now (the action word comes from the
 *     operation the host announces in `cua/operation-submit`);
 *   - it names the session that drives the desktop;
 *   - it carries the goal of that session;
 *   - it stops the turn when the user presses Escape.
 *
 * Vocabulary
 *   lease   — the session that currently holds the desktop. Exactly one
 *             session may hold it; the banner names that one.
 *   action  — what the running official operation is doing, in the host's
 *             language. It is a fact about the running operation, not a guess.
 *   gate    — the goal gate in front of the official channel's tools.
 *
 * The host half wires this file to the host's events; the tests drive this
 * file directly with a fake session, a fake agent and a fake clock.
 */

import {
  FALLBACK_LOCALE,
  actionWordFor,
  composeBanner,
  normalizeLocale,
  sessionLabelFor,
} from './i18n.mjs';
import {
  GATE_BLOCK,
  goalStoreKey,
  runGoalGate,
  sessionIdentity,
} from './goal.mjs';

/** The tool of the official channel that runs a program against the desktop. */
export const PROGRAM_TOOL = 'cua_run_code';

/** The tool of the official channel that performs one operation. */
export const OPERATION_TOOL = 'cua';

/**
 * Whether a call of the official channel operates the desktop.
 *
 * The `cua` tool performs one operation; the `cua_run_code` program tool
 * dispatches those operations from the inside of a program. Both touch the
 * desktop, so both are behind the goal gate.
 *
 * @param {unknown} name the tool name
 * @returns {boolean}
 */
export function isDesktopTool(name) {
  return name === OPERATION_TOOL || name === PROGRAM_TOOL;
}

/**
 * Look one host service up without tripping over an undeclared property.
 *
 * Cordis throws when a plugin reads a property it did not declare in
 * `inject` — including `ctx.locale`, which this host exposes only on the
 * client side. A host without that service has to mean "no host language",
 * not "the plugin failed to mount".
 *
 * @param {unknown} ctx the host context
 * @param {string} name the service name
 * @returns {unknown} the service, or null
 */
export function lookupService(ctx, name) {
  if (ctx === null || typeof ctx !== 'object') return null;
  try {
    const found = ctx.get?.(name);
    if (found) return found;
  } catch {
    // A context without that service: try the property form next.
  }
  try {
    return ctx[name] ?? null;
  } catch {
    // Reading an undeclared Cordis property throws; that is "not there".
    return null;
  }
}

/**
 * The visibility layer of the official channel.
 */
export class ChannelIndicator {
  /**
   * @param {object} options
   * @param {import('./goal.mjs').GoalStore} options.goals the goal store
   * @param {Map<string, object>} [options.gateStates] the gate state, by session
   * @param {() => string} [options.locale] the language of the banner
   * @param {(session: unknown) => string|null} [options.sessionTitle] the host's title of a session
   * @param {number} [options.goalMaxChars] the length of a goal summary
   * @param {string} [options.head] the leading text of the banner (empty means the host language)
   * @param {string} [options.goalTemplate] the goal segment template (empty means the host language)
   * @param {number} [options.idleMs] how long a quiet desktop counts as "the control is over"
   */
  constructor({
    goals,
    gateStates = new Map(),
    locale = () => FALLBACK_LOCALE,
    sessionTitle = () => null,
    goalMaxChars = 24,
    head = '',
    goalTemplate = '',
    idleMs = 30000,
  }) {
    this.goals = goals;
    this.gateStates = gateStates;
    this.readLocale = locale;
    this.readSessionTitle = sessionTitle;
    this.goalMaxChars = goalMaxChars;
    this.head = head;
    this.goalTemplate = goalTemplate;
    this.idleMs = idleMs;
    /** @type {{sessionId: string, session: unknown, agent: unknown}|null} */
    this.lease = null;
    /** The action word of the operation that runs right now. */
    this.action = '';
    /** When the last operation of the lease was announced. */
    this.lastActive = 0;
  }

  /** The language the banner is written in. */
  get locale() {
    return normalizeLocale(this.readLocale()) ?? FALLBACK_LOCALE;
  }

  /**
   * The session that holds the desktop lease.
   * @returns {string|null}
   */
  get leaseSessionId() {
    return this.lease?.sessionId ?? null;
  }

  /**
   * Let the lease go when the desktop has been quiet for a while.
   *
   * The banner must not stay on the screen forever after the last
   * operation: the lease ends `idleMs` after the last announcement.
   *
   * @param {number} [now] the current time in milliseconds
   * @returns {boolean} whether the lease was released
   */
  expireLease(now = Date.now()) {
    if (this.lease === null) return false;
    if (now - this.lastActive < this.idleMs) return false;
    this.lease = null;
    this.action = '';
    return true;
  }

  /**
   * The host announced one operation of the official channel.
   *
   * The event carries the method the native client is about to run and the
   * promise that settles when it is done. The banner shows the action while
   * that promise is open, and the lease belongs to the session that announced
   * it.
   *
   * @param {object} event the `cua/operation-submit` payload
   * @param {(sessionId: unknown) => {session: unknown, agent: unknown}|null} resolveSession
   * @returns {string} the action word the banner shows
   */
  operationSubmitted(event, resolveSession) {
    const language = this.locale;
    const action = actionWordFor(event?.method, language);
    const found = resolveSession?.(event?.sessionId) ?? null;
    if (found !== null) {
      this.lease = { sessionId: event?.sessionId, session: found.session, agent: found.agent };
    }
    this.action = action;
    this.lastActive = Date.now();
    return action;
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
   * @param {(sessionId: unknown) => {session: unknown, agent: unknown}|null} resolveSession
   */
  operationPrepared(event, resolveSession) {
    if (this.lease !== null && this.lease.sessionId === event?.sessionId) {
      this.lastActive = Date.now();
      return;
    }
    const found = resolveSession?.(event?.sessionId) ?? null;
    if (found === null) return;
    this.lease = { sessionId: event?.sessionId, session: found.session, agent: found.agent };
    this.lastActive = Date.now();
  }

  /**
   * The running operation is over.
   *
   * The action word would describe something that already happened, so it goes
   * back to the language's generic word.
   */
  operationFinished() {
    this.action = '';
  }

  /**
   * A turn ended: the gate counts again and the lease of that session is over.
   *
   * @param {unknown} sessionId
   */
  turnEnded(sessionId) {
    this.gateStates.delete(goalStoreKey(sessionId, undefined));
    if (this.lease !== null && this.lease.sessionId === sessionId) {
      this.lease = null;
      this.action = '';
    }
  }

  /**
   * A session is gone: nothing of it is shown any more.
   *
   * @param {unknown} sessionId
   */
  sessionGone(sessionId) {
    this.gateStates.delete(goalStoreKey(sessionId, undefined));
    if (this.lease !== null && this.lease.sessionId === sessionId) this.lease = null;
  }

  /**
   * The banner sentence.
   *
   * The session segment names who is driving the desktop, the action segment
   * says what is happening right now and the goal segment says what the
   * session is for. A missing goal drops its whole segment.
   *
   * @returns {string}
   */
  text() {
    const language = this.locale;
    const session = this.lease?.session ?? null;
    const identity = sessionIdentity(session, this.readSessionTitle(session));
    const name = identity.title ?? sessionLabelFor(identity.kind, language);
    const action = this.action !== '' ? this.action : actionWordFor('', language);
    const goal = this.goals.forSession(goalStoreKey(this.lease?.sessionId, this.lease?.agent?.id));
    return composeBanner({
      head: this.head,
      session: name,
      action,
      goal,
      goalTemplate: this.goalTemplate,
    }, language);
  }

  /**
   * The goal gate in front of the official channel's tools.
   *
   * A session that has not declared a goal is sent back once, with an error
   * the model can act on: declare the goal, then retry the same call. The
   * retry inside the same turn is let through, so a model that ignores the
   * request is never locked out.
   *
   * @param {object} context
   * @param {unknown} context.session the host session of the call
   * @param {unknown} context.agentId the id of the calling agent
   * @param {number|string|undefined} context.turn the turn the call runs in
   * @param {string} context.toolName the bare name of the official tool
   * @param {string} context.message the error the model gets when it is sent back
   * @returns {Error|null} the error to throw, or null to let the call through
   */
  goalGate({ session, agentId, turn, toolName, message }) {
    const outcome = runGoalGate(this.goals, this.gateStates, {
      sessionId: session?.id,
      agentId,
      turn,
      toolName,
    });
    if (outcome.decision !== GATE_BLOCK) return null;
    return new Error(message);
  }

  /**
   * The user pressed Escape: stop the whole turn.
   *
   * The host's own `agent.cancel({ kind: 'user' }, { keepInbox: true })` is
   * the stop button of the UI, so the banner's Escape does exactly what that
   * button does: the running turn ends and the rest of it is not run.
   *
   * @returns {boolean} whether a turn was actually cancelled
   */
  requestStop() {
    const agent = this.lease?.agent;
    if (!agent || typeof agent.cancel !== 'function') return false;
    agent.cancel({ kind: 'user' }, { keepInbox: true });
    return true;
  }
}
