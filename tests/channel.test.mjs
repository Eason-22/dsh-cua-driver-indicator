import test from 'node:test';
import assert from 'node:assert/strict';
import { ChannelIndicator, isDesktopTool, PROGRAM_TOOL, OPERATION_TOOL, lookupService } from '../lib/channel.mjs';
import { GoalStore } from '../lib/goal.mjs';

/**
 * A fake host.
 *
 * The fake carries what the real host carries for the four things this
 * plugin adds: a session with an agent, a session title and a locale. It is
 * deliberately small — the point is to drive the state machine, not to
 * imitate the host.
 */
function fakeHost({ locale = 'zh', title = '整理简历' } = {}) {
  const calls = [];
  const session = {
    id: 'session-1',
    header: { origin: 'user' },
    events: [],
  };
  const agent = {
    id: 'session-1',
    session,
    phase: { kind: 'running', turn: 7 },
    cancel(cause, options) {
      calls.push({ cause, options });
    },
  };
  const host = {
    calls,
    session,
    agent,
    locale,
    title,
    resolveSession(sessionId) {
      if (sessionId !== session.id) return null;
      return { session, agent };
    },
    sessionTitle() {
      return host.title;
    },
  };
  return host;
}

/**
 * The indicator of a fake host.
 * @param {object} host the fake host
 */
function indicatorFor(host, options = {}) {
  const goals = new GoalStore();
  const gateStates = new Map();
  const indicator = new ChannelIndicator({
    goals,
    gateStates,
    locale: () => host.locale,
    sessionTitle: () => host.sessionTitle(),
    goalMaxChars: 24,
    ...options,
  });
  return { indicator, goals, gateStates };
}

// --- The official channel ------------------------------------------------------

test('the official channel is entered through the two official tools', () => {
  assert.equal(OPERATION_TOOL, 'cua');
  assert.equal(PROGRAM_TOOL, 'cua_run_code');
  assert.equal(isDesktopTool('cua'), true);
  assert.equal(isDesktopTool('cua_run_code'), true);
  assert.equal(isDesktopTool('computer_control_goal'), false);
  assert.equal(isDesktopTool('bash'), false);
  assert.equal(isDesktopTool(undefined), false);
});

test('an announced operation becomes the action word of the banner', () => {
  const host = fakeHost();
  const { indicator } = indicatorFor(host);
  const action = indicator.operationSubmitted(
    { sessionId: 'session-1', method: 'click' },
    host.resolveSession,
  );
  assert.equal(action, '正在点击');
  assert.equal(indicator.action, '正在点击');
  assert.equal(indicator.leaseSessionId, 'session-1', 'the session holds the desktop');
});

test('the action word follows the language of the host', () => {
  const host = fakeHost({ locale: 'en' });
  const { indicator } = indicatorFor(host);
  assert.equal(
    indicator.operationSubmitted({ sessionId: 'session-1', method: 'typeText' }, host.resolveSession),
    'typing',
  );
  host.locale = 'de';
  assert.equal(
    indicator.operationSubmitted({ sessionId: 'session-1', method: 'typeText' }, host.resolveSession),
    'tippt',
  );
});

test('the banner names the session, the action and the goal', () => {
  const host = fakeHost();
  const { indicator, goals } = indicatorFor(host);
  goals.setModelGoal('session-1', '改简历');
  indicator.operationSubmitted({ sessionId: 'session-1', method: 'click' }, host.resolveSession);
  assert.equal(indicator.text(), 'DSH 正在控制电脑 · 会话《整理简历》 · 正在点击 · 目标：改简历');
});

test('the banner falls back to the kind of the session when the title is machine text', () => {
  const host = fakeHost({ title: 'AgentTeams automatic task assignment fro' });
  const { indicator } = indicatorFor(host);
  indicator.operationSubmitted({ sessionId: 'session-1', method: 'click' }, host.resolveSession);
  assert.ok(!indicator.text().includes('AgentTeams'), 'the machine title is nowhere in the banner');
  assert.ok(indicator.text().includes('主会话'));
});

test('the operation that ran is over: the action word goes back to the generic one', () => {
  const host = fakeHost();
  const { indicator } = indicatorFor(host);
  indicator.operationSubmitted({ sessionId: 'session-1', method: 'click' }, host.resolveSession);
  indicator.operationFinished();
  assert.equal(indicator.action, '');
  assert.ok(indicator.text().includes('正在操作桌面'), 'the generic word takes its place');
});

test('a prepared operation keeps the lease of its session', () => {
  const host = fakeHost();
  const { indicator } = indicatorFor(host);
  indicator.operationPrepared({ sessionId: 'session-1', method: 'click' }, host.resolveSession);
  assert.equal(indicator.leaseSessionId, 'session-1');
  assert.equal(indicator.action, '', 'preparing does not name an action');
});

test('an operation of an unknown session takes no lease', () => {
  const host = fakeHost();
  const { indicator } = indicatorFor(host);
  indicator.operationSubmitted({ sessionId: 'session-404', method: 'click' }, host.resolveSession);
  assert.equal(indicator.leaseSessionId, null);
});

test('the end of a turn releases the lease of that session', () => {
  const host = fakeHost();
  const { indicator } = indicatorFor(host);
  indicator.operationSubmitted({ sessionId: 'session-1', method: 'click' }, host.resolveSession);
  indicator.turnEnded('session-1');
  assert.equal(indicator.leaseSessionId, null, 'the lease is over');
  assert.equal(indicator.action, '', 'the action word of the finished turn is gone');
});

test('a session that is gone leaves nothing behind', () => {
  const host = fakeHost();
  const { indicator, goals } = indicatorFor(host);
  goals.setModelGoal('session-1', '改简历');
  indicator.operationSubmitted({ sessionId: 'session-1', method: 'click' }, host.resolveSession);
  indicator.sessionGone('session-1');
  assert.equal(indicator.leaseSessionId, null);
});

test('a quiet desktop ends the lease: the banner does not stay for ever', () => {
  const host = fakeHost();
  const { indicator } = indicatorFor(host, { idleMs: 1000 });
  indicator.operationSubmitted({ sessionId: 'session-1', method: 'click' }, host.resolveSession);
  const started = indicator.lastActive;
  assert.equal(indicator.expireLease(started + 500), false, 'the lease is still held');
  assert.equal(indicator.leaseSessionId, 'session-1');
  assert.equal(indicator.expireLease(started + 5000), true, 'the quiet desktop ended the lease');
  assert.equal(indicator.leaseSessionId, null);
  assert.equal(indicator.action, '', 'the action word of the finished turn is gone');
});

// --- The goal gate -------------------------------------------------------------

test('a desktop call without a declared goal is sent back once', () => {
  const host = fakeHost();
  const { indicator } = indicatorFor(host);
  const context = {
    session: host.session,
    agentId: host.agent.id,
    turn: 7,
    toolName: 'cua_run_code',
    message: 'declare a goal first',
  };
  const first = indicator.goalGate(context);
  assert.ok(first instanceof Error, 'the call is sent back with an error');
  assert.equal(first.message, 'declare a goal first');
  const second = indicator.goalGate(context);
  assert.equal(second, null, 'the retry inside the same turn is let through');
});

test('the gate lets a session with a declared goal through', () => {
  const host = fakeHost();
  const { indicator, goals } = indicatorFor(host);
  goals.setModelGoal('session-1', '改简历');
  const error = indicator.goalGate({
    session: host.session,
    agentId: host.agent.id,
    turn: 7,
    toolName: 'cua_run_code',
    message: 'declare a goal first',
  });
  assert.equal(error, null);
});

test('the gate counts per turn', () => {
  const host = fakeHost();
  const { indicator } = indicatorFor(host);
  const context = {
    session: host.session,
    agentId: host.agent.id,
    turn: 7,
    toolName: 'cua_run_code',
    message: 'declare a goal first',
  };
  assert.ok(indicator.goalGate(context) instanceof Error);
  assert.equal(indicator.goalGate(context), null, 'the retry is let through');
  assert.ok(indicator.goalGate({ ...context, turn: 8 }) instanceof Error, 'the next turn counts again');
});

test('the gate lets a call without a usable turn through', () => {
  // A gate that cannot tell the first call of a turn from the retry would
  // lock the desktop out for good. A call the host does not place in a turn
  // is let through.
  const host = fakeHost();
  const { indicator } = indicatorFor(host);
  const error = indicator.goalGate({
    session: host.session,
    agentId: host.agent.id,
    turn: undefined,
    toolName: 'cua_run_code',
    message: 'declare a goal first',
  });
  assert.equal(error, null);
});

// --- The physical Escape -------------------------------------------------------

test('Escape cancels the running turn the way the stop button does', () => {
  const host = fakeHost();
  const { indicator } = indicatorFor(host);
  indicator.operationSubmitted({ sessionId: 'session-1', method: 'click' }, host.resolveSession);
  assert.equal(indicator.requestStop(), true);
  assert.equal(host.calls.length, 1, 'the agent was cancelled once');
  assert.deepEqual(host.calls[0].cause, { kind: 'user' });
  assert.deepEqual(host.calls[0].options, { keepInbox: true });
});

test('Escape without a session that holds the desktop cancels nothing', () => {
  const host = fakeHost();
  const { indicator } = indicatorFor(host);
  assert.equal(indicator.requestStop(), false);
  assert.equal(host.calls.length, 0);
});

// --- Service lookup -------------------------------------------------------------

test('a service lookup survives a context that throws on undeclared properties', () => {
  // Cordis throws when a plugin reads a property it did not declare in
  // inject. That is exactly what happened to `ctx.locale` on the desktop
  // host: the plugin failed to mount with "cannot get property locale
  // without inject". The lookup must treat it as "the host has no such
  // service", not as a crash.
  const ctx = new Proxy({ get: () => undefined }, {
    get(target, property) {
      if (property === 'get') return target.get;
      throw new Error(`cannot get property "${String(property)}" without inject`);
    },
  });
  assert.equal(lookupService(ctx, 'locale'), null);
});

test('a service lookup prefers ctx.get and falls back to the property', () => {
  const viaGet = { get: () => ({ via: 'get' }) };
  assert.deepEqual(lookupService(viaGet, 'locale'), { via: 'get' });

  const viaProperty = { get: () => undefined, locale: { via: 'property' } };
  assert.deepEqual(lookupService(viaProperty, 'locale'), { via: 'property' });

  assert.equal(lookupService(null, 'locale'), null);
});
