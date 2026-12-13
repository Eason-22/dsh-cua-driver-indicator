import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ACTION_METHODS,
  CALLER_OPERATION_METHODS,
  DICTIONARIES,
  FALLBACK_LOCALE,
  NATIVE_ONLY_OPERATION_METHODS,
  SUPPORTED_LOCALES,
  actionWordFor,
  composeBanner,
  dictionaryFor,
  escHintFor,
  goalRequiredMessage,
  normalizeLocale,
  resolveDictionary,
  sessionLabelFor,
} from '../lib/i18n.mjs';

// --- The languages --------------------------------------------------------------
//
// The banner follows the host's language. Eight languages ship; a key a
// language lacks falls back to English; a language the plugin does not know
// at all falls back to English as well.

test('eight languages ship, and English is the fallback', () => {
  assert.deepEqual(
    [...SUPPORTED_LOCALES].sort(),
    ['de', 'en', 'es', 'fr', 'ja', 'pt', 'ru', 'zh'],
  );
  assert.equal(FALLBACK_LOCALE, 'en');
  for (const locale of SUPPORTED_LOCALES) {
    assert.ok(DICTIONARIES[locale], `${locale} has a dictionary`);
  }
});

test('the locale of a host is normalized to a language', () => {
  assert.equal(normalizeLocale('zh-CN'), 'zh');
  assert.equal(normalizeLocale('zh_CN'), 'zh');
  assert.equal(normalizeLocale('pt_BR'), 'pt');
  assert.equal(normalizeLocale('EN'), 'en');
  assert.equal(normalizeLocale('ja'), 'ja');
  assert.equal(normalizeLocale('de-AT'), 'de');
});

test('a language the plugin does not know is no language', () => {
  assert.equal(normalizeLocale('kl'), null);
  assert.equal(normalizeLocale(''), null);
  assert.equal(normalizeLocale(null), null);
  assert.equal(normalizeLocale(42), null);
  assert.equal(normalizeLocale(undefined), null);
});

// --- The action words ----------------------------------------------------------
//
// The action word comes from the method of the operation the host announces,
// so it is a fact about the running operation rather than a guess.

test('the method list is the hand-copied official vocabulary, checked item by item', () => {
  // What this pins: the module's two lists and the two lists written out below
  // agree. Both sides are transcribed BY HAND from `@deepseek-ai/dsh-cua`
  // 0.3.0-rc.1 — the test cannot read the installed package, so a host that
  // adds an operation will not fail this test. What it does catch is a typo,
  // a rename, a duplicate or a dangling word on either side. Following the
  // official protocol on a host upgrade stays a manual step.
  assert.deepEqual([...ACTION_METHODS], [
    ...CALLER_OPERATION_METHODS,
    ...NATIVE_ONLY_OPERATION_METHODS,
  ]);
  assert.equal(new Set(ACTION_METHODS).size, ACTION_METHODS.length, 'no duplicates');

  // The caller's side, hand-copied from the `cua` request schema.
  assert.deepEqual([...CALLER_OPERATION_METHODS], [
    'getCapabilities', 'listApps', 'findApps', 'getApp', 'launchApp', 'activate',
    'show', 'listWindows', 'getState', 'listActions', 'getActionSchema',
    'performAction', 'invoke', 'toggleMouse', 'mouseMove', 'click', 'setValue',
    'selectText', 'typeText', 'paste', 'pressKey', 'sendKeyEvent', 'scroll',
    'drag', 'screenshot',
  ]);
  // The native-only side, hand-copied from `NativeOnlyOperations`.
  assert.deepEqual([...NATIVE_ONLY_OPERATION_METHODS], [
    'permissionStatus', 'applicationIcons', 'requestPermission',
    'openPermissionSettings', 'getHeldInputs', 'releaseHeldInputs',
  ]);
});

test('every language carries every method of the official channel', () => {
  for (const locale of SUPPORTED_LOCALES) {
    const actions = DICTIONARIES[locale]?.actions ?? {};
    for (const method of ACTION_METHODS) {
      const word = actions[method];
      assert.equal(typeof word, 'string', `${locale} has a word for ${method}`);
      assert.ok(word.trim() !== '', `${locale} has a non-empty word for ${method}`);
    }
  }
});

test('a language carries no word for an operation that does not exist', () => {
  // The other direction: a leftover key would show a word for a method the
  // channel never sends, and would hide a typo in the method name.
  for (const locale of SUPPORTED_LOCALES) {
    for (const key of Object.keys(DICTIONARIES[locale].actions ?? {})) {
      assert.ok(
        ACTION_METHODS.includes(key),
        `${locale} has a word for ${key}, which is not an official operation`,
      );
    }
  }
});

test('an operation the host announces gets the word of the host language', () => {
  assert.equal(actionWordFor('click', 'zh'), '正在点击');
  assert.equal(actionWordFor('click', 'en'), 'clicking');
  assert.equal(actionWordFor('typeText', 'en'), 'typing');
  assert.equal(actionWordFor('typeText', 'ja'), '入力中');
  assert.equal(actionWordFor('screenshot', 'ru'), 'делает снимок экрана');
});

test('an operation nobody mapped falls back to the generic word', () => {
  assert.equal(actionWordFor('someBrandNewMethod', 'en'), 'operating the desktop');
  assert.equal(actionWordFor('', 'zh'), '正在操作桌面');
  assert.equal(actionWordFor(null, 'zh'), '正在操作桌面');
  assert.equal(actionWordFor(undefined, 'en'), 'operating the desktop');
  assert.equal(actionWordFor(42, 'en'), 'operating the desktop');
});

test('the action word is never empty and never a method name', () => {
  for (const locale of SUPPORTED_LOCALES) {
    for (const method of [...ACTION_METHODS, 'unknownMethod', '']) {
      const word = actionWordFor(method, locale);
      assert.ok(word.length > 0, `${locale} says something for ${method}`);
      assert.notEqual(word, method, `${locale} does not show the method name`);
    }
  }
});

test('a key a language lacks falls back to English', () => {
  const merged = resolveDictionary({ actions: { click: 'klikken' } }, 'nl');
  assert.equal(merged.actions.click, 'klikken', 'the word the language has is kept');
  assert.equal(
    merged.actions.typeText,
    DICTIONARIES[FALLBACK_LOCALE].actions.typeText,
    'the word the language lacks comes from English',
  );
  assert.equal(merged.head, DICTIONARIES[FALLBACK_LOCALE].head, 'the other keys fall back too');
});

test('an unknown language uses the English dictionary', () => {
  const dictionary = dictionaryFor('kl');
  assert.equal(dictionary.head, DICTIONARIES[FALLBACK_LOCALE].head);
  assert.equal(dictionary.actions.click, DICTIONARIES[FALLBACK_LOCALE].actions.click);
});

// --- The session label ---------------------------------------------------------

test('the label of a session kind is worded in the host language', () => {
  assert.equal(sessionLabelFor('main', 'zh'), '主会话');
  assert.equal(sessionLabelFor('main', 'en'), 'main session');
  assert.equal(sessionLabelFor('subagent', 'en'), 'subagent');
  assert.equal(sessionLabelFor('subagentTask', 'en'), 'subagent task');
  assert.equal(sessionLabelFor('subagentTask', 'fr'), 'tâche de sous-agent');
});

test('an unknown session kind falls back to the main session', () => {
  assert.equal(sessionLabelFor('nonsense', 'en'), 'main session');
  assert.equal(sessionLabelFor(undefined, 'zh'), '主会话');
});

// --- The banner sentence -------------------------------------------------------

test('the banner names the session, the action and the goal', () => {
  assert.equal(
    composeBanner({ session: '整理简历', action: '正在点击', goal: '改简历' }, 'zh'),
    'DSH 正在控制电脑 · 会话《整理简历》 · 正在点击 · 目标：改简历',
  );
});

test('the goal segment is dropped when there is no goal', () => {
  assert.equal(
    composeBanner({ session: '整理简历', action: '正在看屏幕', goal: null }, 'zh'),
    'DSH 正在控制电脑 · 会话《整理简历》 · 正在看屏幕',
  );
  assert.equal(
    composeBanner({ session: '整理简历', action: '正在看屏幕', goal: '   ' }, 'zh'),
    'DSH 正在控制电脑 · 会话《整理简历》 · 正在看屏幕',
  );
  assert.ok(
    !composeBanner({ session: '整理简历', action: '正在看屏幕' }, 'zh').includes('目标'),
    'no empty "目标：" is left behind',
  );
});

test('the action segment is always there', () => {
  const banner = composeBanner({ session: '整理简历' }, 'zh');
  assert.ok(banner.includes('正在操作桌面'), 'an unknown action falls back to a safe word');
  assert.ok(banner.length > 0);
});

test('the banner falls back to a head and a session label', () => {
  assert.equal(
    composeBanner({ session: '', action: '' }, 'zh'),
    'DSH 正在控制电脑 · 会话《主会话》 · 正在操作桌面',
  );
});

test('a goal template without {goal} is concatenated with the goal', () => {
  assert.equal(
    composeBanner({ session: '整理简历', action: '正在点击', goal: '改简历', goalTemplate: '正在处理: ' }, 'zh'),
    'DSH 正在控制电脑 · 会话《整理简历》 · 正在点击 · 正在处理: 改简历',
  );
});

test('the banner follows the host language', () => {
  assert.equal(
    composeBanner({ session: 'Résumé', action: 'clicking', goal: 'fix it' }, 'en'),
    'DSH is controlling the computer · Session "Résumé" · clicking · Goal: fix it',
  );
  assert.equal(
    composeBanner({ session: '履歴書', action: 'クリック中', goal: '直す' }, 'ja'),
    'DSH がパソコンを操作しています · セッション《履歴書》 · クリック中 · 目標：直す',
  );
});

test('the banner keeps a dollar sign in the goal as it is', () => {
  const banner = composeBanner({ session: 'x', action: 'y', goal: '$& $1' }, 'en');
  assert.ok(banner.includes('$& $1'), 'the goal is not interpreted');
});

// --- The stop hint and the message the model gets ------------------------------

test('the stop hint is worded in the host language', () => {
  assert.equal(escHintFor('zh'), 'Esc 停止');
  assert.equal(escHintFor('en'), 'Esc stops');
  assert.equal(escHintFor('de'), 'Esc stoppt');
  assert.equal(escHintFor('kl'), 'Esc stops', 'an unknown language falls back to English');
});

test('the message the model gets names the tool and the limit', () => {
  const message = goalRequiredMessage('zh', 24);
  assert.ok(message.includes('computer_control_goal'), 'the message says what to call');
  assert.ok(message.includes('24'), 'the message says how long the goal may be');
  assert.ok(goalRequiredMessage('en', 12).includes('12'), 'the English message counts too');
  assert.ok(goalRequiredMessage('kl', 24).length > 0, 'an unknown language still gets a message');
});
