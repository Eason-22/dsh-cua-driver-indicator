import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  OFFICIAL_TOOL_PREFIX,
  OFFICIAL_PACKAGES,
  PROVIDER_STATUS,
  DEFAULT_PROVIDER_BUNDLE,
  DEFAULT_PROVIDER_RANGE,
  INSTALL_CODE,
  RESTART_CODE,
  RESTART_HINT,
  UNKNOWN_VERSION,
  buildInstallTarget,
  detectProviderStatus,
  describeInstallResult,
  installProvider,
  isProviderVerified,
  isVersionRange,
  locateOfficialPackageDir,
  mapInstallOutcome,
  mergeReleaseAgeExclude,
  needsUserAction,
  needsVersionAlign,
  readHostVersion,
  readInstalledVersion,
  readOfficialPackageVersion,
  readOfficialRows,
  restartProvider,
} from '../lib/provider.mjs';

/** The repository root: the directory that holds package.json. */
const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));

/** The two official rows, as the host's plugin list reports them. */
const REGISTRY_ROW = {
  entryId: 'computer-use-registry',
  moduleName: '@deepseek-ai/dsh-computer-use',
  enabled: true,
};
const NATIVE_ROW = {
  entryId: 'computer-use-cua-driver-native',
  moduleName: '@deepseek-ai/dsh-experimental-computer-use-cua-driver-native',
  enabled: true,
};

/** A tool registry that holds the given tool names. */
function toolsWith(names) {
  return { definitions: () => names.map((name) => ({ name })) };
}

/** The host's plugin list. */
function pluginsWith(rows) {
  return rows.map((row) => ({
    entryId: row.entryId,
    moduleName: row.moduleName,
    enabled: row.enabled,
  }));
}

/** The host's bundle list. */
function bundlesWith(entries) {
  return entries.map((entry) => ({
    name: entry.name,
    version: entry.version,
    availability: entry.availability ?? 'profile',
  }));
}

test('available: the official tools are registered', () => {
  const state = detectProviderStatus({
    tools: toolsWith([`${OFFICIAL_TOOL_PREFIX}click`, 'write_file']),
    plugins: pluginsWith([REGISTRY_ROW, NATIVE_ROW]),
    bundles: bundlesWith([{ name: '@deepseek-ai/dsh-computer-use', version: '9.9.9' }]),
  });
  assert.equal(state.status, PROVIDER_STATUS.AVAILABLE);
  assert.equal(state.toolPresent, true);
  assert.equal(state.installed, true);
  assert.equal(needsUserAction(state.status), false);
});

test('missing: neither the official rows nor the official tools are there', () => {
  const state = detectProviderStatus({
    tools: toolsWith(['write_file']),
    plugins: pluginsWith([{ entryId: 'other', moduleName: 'dsh-other', enabled: true }]),
    bundles: bundlesWith([]),
  });
  assert.equal(state.status, PROVIDER_STATUS.MISSING);
  assert.equal(state.installed, false);
  assert.equal(needsUserAction(state.status), true);
});

test('installed-disabled: the official rows are there but one of them is off', () => {
  const state = detectProviderStatus({
    tools: toolsWith([]),
    plugins: pluginsWith([REGISTRY_ROW, { ...NATIVE_ROW, enabled: false }]),
    bundles: bundlesWith([]),
  });
  assert.equal(state.status, PROVIDER_STATUS.INSTALLED_DISABLED);
  assert.equal(state.installed, true);
  assert.equal(state.enabled, false);
  assert.equal(state.rows.length, 2);
});

test('installed-inactive: the rows are on, yet the tools never appeared', () => {
  const state = detectProviderStatus({
    tools: toolsWith([]),
    plugins: pluginsWith([REGISTRY_ROW, NATIVE_ROW]),
    bundles: bundlesWith([
      { name: '@deepseek-ai/dsh-computer-use', version: '9.9.9' },
      { name: '@deepseek-ai/dsh-web-app', version: '8.8.8', availability: 'installation' },
    ]),
  });
  assert.equal(state.status, PROVIDER_STATUS.INSTALLED_INACTIVE);
  assert.equal(state.installed, true);
  assert.equal(state.enabled, true);
  // The two real readings the panel shows: the official package that is
  // installed, and the host it runs in.
  assert.equal(state.officialPackageVersion, '9.9.9');
  assert.equal(state.hostVersion, '8.8.8');
});

test('unknown: the host has no tool registry, and nothing crashes', () => {
  const state = detectProviderStatus({
    tools: null,
    plugins: pluginsWith([REGISTRY_ROW, NATIVE_ROW]),
    bundles: bundlesWith([]),
  });
  assert.equal(state.status, PROVIDER_STATUS.UNKNOWN);
  assert.equal(state.toolKnown, false);
  assert.equal(needsUserAction(state.status), false);
});

test('unknown: a tool registry that throws is not a crash either', () => {
  const state = detectProviderStatus({
    tools: {
      definitions() {
        throw new Error('the registry is broken');
      },
    },
    plugins: pluginsWith([]),
    bundles: bundlesWith([]),
  });
  assert.equal(state.status, PROVIDER_STATUS.UNKNOWN);
});

test('unknown: the plugin list cannot be read, so missing is not claimed', () => {
  const state = detectProviderStatus({
    tools: toolsWith([]),
    plugins: null,
    bundles: null,
  });
  assert.equal(state.status, PROVIDER_STATUS.UNKNOWN);
  assert.equal(state.pluginKnown, false);
});

test('the version readings say "unknown" instead of guessing', () => {
  assert.equal(readOfficialPackageVersion(null), UNKNOWN_VERSION);
  assert.equal(readOfficialPackageVersion([]), UNKNOWN_VERSION);
  assert.equal(readHostVersion(null), UNKNOWN_VERSION);
  assert.equal(readHostVersion([]), UNKNOWN_VERSION);
});

test('the installed version is read from the manifest of the installed package', () => {
  const version = readInstalledVersion('/tmp/official', (file) => {
    assert.equal(file, '/tmp/official/package.json');
    return JSON.stringify({ name: '@deepseek-ai/dsh-computer-use', version: '0.2.2-rc.3' });
  });
  assert.equal(version, '0.2.2-rc.3');
});

test('an unreadable manifest is "unknown", never a guess', () => {
  assert.equal(readInstalledVersion('', () => '{}'), UNKNOWN_VERSION);
  assert.equal(readInstalledVersion('   ', () => '{}'), UNKNOWN_VERSION);
  assert.equal(readInstalledVersion('/tmp/official', () => {
    throw new Error('the directory is gone');
  }), UNKNOWN_VERSION);
  assert.equal(readInstalledVersion('/tmp/official', () => 'not json at all'), UNKNOWN_VERSION);
  assert.equal(readInstalledVersion('/tmp/official', () => JSON.stringify({ name: 'x' })), UNKNOWN_VERSION);
});

test('the official rows carry the directory the package was installed into', () => {
  const rows = readOfficialRows([
    { ...REGISTRY_ROW, packageDir: '/tmp/registry' },
    { ...NATIVE_ROW, packageDir: '/tmp/native' },
  ]);
  assert.equal(rows.known, true);
  assert.equal(rows.rows.length, 2);
  assert.deepEqual(rows.rows.map((row) => row.packageDir).sort(), ['/tmp/native', '/tmp/registry']);
});

test('the version alignment is asked for only on a real drift', () => {
  assert.equal(needsVersionAlign({
    installed: true,
    hostVersion: '0.2.2-rc.5',
    installedVersion: '0.2.2-rc.3',
  }), true);
  assert.equal(needsVersionAlign({
    installed: true,
    hostVersion: '0.2.2-rc.5',
    installedVersion: '0.2.2-rc.5',
  }), false);
  assert.equal(needsVersionAlign({
    installed: false,
    hostVersion: '0.2.2-rc.5',
    installedVersion: '0.2.2-rc.3',
  }), false);
  assert.equal(needsVersionAlign({
    installed: true,
    hostVersion: UNKNOWN_VERSION,
    installedVersion: '0.2.2-rc.3',
  }), false);
  assert.equal(needsVersionAlign({
    installed: true,
    hostVersion: '0.2.2-rc.5',
    installedVersion: UNKNOWN_VERSION,
  }), false);
});

test('the official packages are the two rows of the computer-control channel', () => {
  assert.equal(OFFICIAL_PACKAGES.length, 2);
  assert.deepEqual(OFFICIAL_PACKAGES.map((entry) => entry.row).sort(), [
    'computer-use-cua-driver-native',
    'computer-use-registry',
  ]);
  for (const entry of OFFICIAL_PACKAGES) {
    assert.ok(entry.name.startsWith('@deepseek-ai/dsh-'));
  }
});

test('the install target is a package name plus a range, never a fixed version', () => {
  const target = buildInstallTarget(DEFAULT_PROVIDER_BUNDLE, DEFAULT_PROVIDER_RANGE);
  assert.equal(target.ok, true);
  assert.equal(target.spec, `${DEFAULT_PROVIDER_BUNDLE}@${DEFAULT_PROVIDER_RANGE}`);
  assert.ok(!/\d+\.\d+\.\d+/.test(target.spec), 'the target must not carry a fixed version');
});

test('a fixed version is refused as an install target', () => {
  const target = buildInstallTarget(DEFAULT_PROVIDER_BUNDLE, '1.2.3');
  assert.equal(target.ok, false);
  assert.equal(target.code, INSTALL_CODE.INVALID_TARGET);
  assert.equal(isVersionRange('1.2.3'), false);
  assert.equal(isVersionRange('1.2.3-rc.1'), false);
  assert.equal(isVersionRange('>=1'), true);
  assert.equal(isVersionRange('^1.2.0'), true);
  assert.equal(isVersionRange('1.x'), true);
  assert.equal(isVersionRange('next'), true);
  assert.equal(isVersionRange(''), false);
});

test('install() answers with a structured result and never turns a failure into a success', async () => {
  const applied = await installProvider({
    install: async () => ({ changed: true, application: 'applied', stage: 'install', target: 'x' }),
    bundleName: DEFAULT_PROVIDER_BUNDLE,
    bundleRange: DEFAULT_PROVIDER_RANGE,
  });
  assert.equal(applied.ok, true);
  assert.equal(applied.needRestart, false);
  assert.equal(typeof applied.message, 'string');

  const network = await installProvider({
    install: async () => ({
      changed: false,
      application: 'failed',
      stage: 'install',
      target: 'x',
      packageResult: { kind: 'network', exitCode: 1, output: '', truncated: false, logPath: '' },
    }),
    bundleName: DEFAULT_PROVIDER_BUNDLE,
    bundleRange: DEFAULT_PROVIDER_RANGE,
  });
  assert.equal(network.ok, false);
  assert.equal(network.code, INSTALL_CODE.REGISTRY_UNREACHABLE);
  assert.equal(network.needRestart, false);

  const missing = await installProvider({
    install: async () => ({
      changed: false,
      application: 'failed',
      stage: 'install',
      target: 'x',
      packageResult: { kind: 'not-found', exitCode: 1, output: '', truncated: false, logPath: '' },
    }),
    bundleName: DEFAULT_PROVIDER_BUNDLE,
    bundleRange: DEFAULT_PROVIDER_RANGE,
  });
  assert.equal(missing.ok, false);
  assert.equal(missing.code, INSTALL_CODE.NOT_INSTALLABLE);

  const thrown = await installProvider({
    install: async () => {
      throw new Error('the installer exploded');
    },
    bundleName: DEFAULT_PROVIDER_BUNDLE,
    bundleRange: DEFAULT_PROVIDER_RANGE,
  });
  assert.equal(thrown.ok, false);
  assert.equal(thrown.code, INSTALL_CODE.FAILED);
  assert.match(thrown.message, /exploded/);
});

test('a cancelled installation is reported as refused', () => {
  const outcome = mapInstallOutcome({ changed: false, application: 'cancelled', stage: 'install', target: 'x' });
  assert.equal(outcome.ok, false);
  assert.equal(outcome.code, INSTALL_CODE.REFUSED);
});

test('an installation that needs a restart says so', () => {
  const outcome = mapInstallOutcome({
    changed: true,
    application: 'restart-required',
    stage: 'install',
    target: 'x',
    restartReason: 'no-hmr',
  });
  assert.equal(outcome.ok, true);
  assert.equal(outcome.needRestart, true);
});

test('restart() does nothing at all when the restart plugin is not there', async () => {
  let called = 0;
  const outcome = await restartProvider({
    request: async () => {
      called += 1;
      return { ok: true, status: 200 };
    },
    origin: 'http://127.0.0.1:1234',
    enabled: false,
  });
  assert.equal(called, 0);
  assert.equal(outcome.ok, false);
  assert.equal(outcome.code, RESTART_CODE.NOT_AVAILABLE);
});

test('restart() posts to the restart route with restart:true, and only when it is allowed', async () => {
  const calls = [];
  const outcome = await restartProvider({
    request: async (url, init) => {
      calls.push({ url, init });
      return { ok: true, status: 200, payload: { ok: true, restartRequested: true } };
    },
    origin: 'http://127.0.0.1:1234',
    parkPath: '/__dsh_autorestart/park',
    enabled: true,
    sessionId: 'session-1',
  });
  assert.equal(outcome.ok, true);
  assert.equal(outcome.needRestart, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'http://127.0.0.1:1234/__dsh_autorestart/park');
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.headers['content-type'], 'application/json');
  const body = JSON.parse(calls[0].init.body);
  assert.equal(body.restart, true);
  assert.equal(body.sessionId, 'session-1');
});

test('restart() reports a failed call instead of pretending it worked', async () => {
  const thrown = await restartProvider({
    request: async () => {
      throw new Error('connection refused');
    },
    origin: 'http://127.0.0.1:1234',
    enabled: true,
  });
  assert.equal(thrown.ok, false);
  assert.equal(thrown.code, RESTART_CODE.CALL_FAILED);

  const refused = await restartProvider({
    request: async () => ({ ok: false, status: 500 }),
    origin: 'http://127.0.0.1:1234',
    enabled: true,
  });
  assert.equal(refused.ok, false);
  assert.equal(refused.code, RESTART_CODE.CALL_FAILED);

  // The route answered, but the restart was NOT queued: saying "restarting"
  // here would be a lie.
  const notQueued = await restartProvider({
    request: async () => ({ ok: true, status: 200, payload: { ok: true, restartRequested: false } }),
    origin: 'http://127.0.0.1:1234',
    enabled: true,
  });
  assert.equal(notQueued.ok, false);
  assert.equal(notQueued.code, RESTART_CODE.CALL_FAILED);
});

test('the source never names a fixed version of an official package', () => {
  const sources = [
    'lib/index.js',
    'lib/provider.mjs',
    'lib/goal.mjs',
    'lib/series.mjs',
    'client.js',
    'package.json',
    'provider-bundle/package.json',
    'provider-bundle/cordis.patch.yml',
  ];
  for (const file of sources) {
    const text = readFileSync(path.join(root, file), 'utf8');
    for (const entry of OFFICIAL_PACKAGES) {
      const escaped = entry.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      // `name@1.2.3` (a fixed version) must not appear anywhere.
      assert.ok(
        !new RegExp(`${escaped}@\\d+\\.\\d+\\.\\d+`).test(text),
        `${file} must not carry a fixed version of ${entry.name}`,
      );
    }
  }
});

test('the provider bundle depends on the official packages by range, not by version', () => {
  const manifest = JSON.parse(readFileSync(path.join(root, 'provider-bundle/package.json'), 'utf8'));
  const dependencies = manifest.dependencies ?? {};
  for (const entry of OFFICIAL_PACKAGES) {
    assert.ok(entry.name in dependencies, `${entry.name} must be a dependency of the provider bundle`);
    assert.equal(isVersionRange(dependencies[entry.name]), true, `${entry.name} must be a range`);
  }
});

test('the provider bundle is not part of this package', () => {
  const manifest = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
  const files = manifest.files ?? [];
  for (const entry of files) {
    assert.ok(!entry.includes('provider-bundle') || entry.startsWith('!'), 'provider-bundle must be excluded');
  }
  assert.ok(files.includes('client.js'), 'the browser half must be published');
  assert.ok(manifest.dsh?.client?.platform === 'web', 'the package must declare its client half');
  assert.ok(manifest.exports['./client'] === './client.js', 'the client half must be exported');
});

test('the blocking overlay is gone for good', () => {
  const client = readFileSync(path.join(root, 'client.js'), 'utf8');
  for (const gone of ['aria-modal', 'shell.overlay', 'ProviderPanel', 'OVERLAY_STYLE', 'CARD_STYLE', '本插件需要官方的', '去设置页启用', '暂不安装', 'fetch(ROUTE']) {
    assert.ok(!client.includes(gone), `client.js must no longer carry ${gone}`);
  }
  assert.match(client, /inject:\s*\[\]/u, 'the client half must ask for no service');
});

test('the route waits for the web server instead of taking it at mount time', () => {
  const host = readFileSync(path.join(root, 'lib/index.js'), 'utf8');
  const region = /if \(providerSettings\.enabled\) \{([\s\S]*?)\n {2}\}\n/u.exec(host);
  assert.ok(region !== null, 'the provider gate must exist');
  const gate = region[1];
  // The wait-for-ready path, the same shape dsh-goal-board uses.
  assert.match(gate, /inject\.call\(ctx, \['webServer'\]/u);
  assert.match(gate, /server\.register\(buildProviderRoute\(\)\)/u);
  // The old shape - grabbing the service while mounting - must be gone.
  assert.ok(!/const server = webServer\(\);/u.test(gate), 'the web server must not be taken at mount time');
  // Every way it can fail leaves a readable line.
  assert.match(gate, /the official-channel route could not be scheduled/u);
  assert.match(gate, /the official-channel route was refused/u);
  assert.match(gate, /the official-channel route is registered/u);
});

test('the version alignment runs even when the provider check is switched off', () => {
  const host = readFileSync(path.join(root, 'lib/index.js'), 'utf8');
  const region = /if \(providerSettings\.enabled\) \{([\s\S]*?)\n {2}\}\n/u.exec(host);
  assert.ok(region !== null, 'the provider gate must exist');
  const gate = region[1];
  // The self-heal must NOT sit behind the gate: with `providerCheckEnabled:
  // false` the gate never opens, so a host upgrade would leave the two
  // official packages on the old version forever.
  assert.ok(!gate.includes('alignOfficialVersions'), 'the version alignment must not be gated by providerCheckEnabled');
  // It is still called - just outside the gate, after it.
  assert.match(host, /if \(needsVersionAlign\(state\)\) \{\s*alignOfficialVersions\(state\);/u, 'the version alignment must still be called');
  assert.ok(
    host.lastIndexOf('alignOfficialVersions(state)') > region.index + region[0].length,
    'the version alignment must run after the provider gate, not inside it',
  );
});

test('one official row is not an installed channel', () => {
  const state = detectProviderStatus({
    tools: toolsWith([]),
    plugins: pluginsWith([REGISTRY_ROW]),
    bundles: bundlesWith([]),
  });
  // One row alone can never bring the official tools up, so the channel is
  // NOT installed and the install is NOT verified.
  assert.equal(state.installed, false);
  assert.equal(state.enabled, false);
  assert.equal(state.partial, true);
  assert.equal(isProviderVerified(state), false);
  assert.equal(state.status, PROVIDER_STATUS.MISSING);
});

test('both official rows together are an installed channel', () => {
  const state = detectProviderStatus({
    tools: toolsWith([]),
    plugins: pluginsWith([REGISTRY_ROW, NATIVE_ROW]),
    bundles: bundlesWith([]),
  });
  assert.equal(state.installed, true);
  assert.equal(state.partial, false);
  assert.equal(isProviderVerified(state), true);
});

test('an install answer the host never described is not a success', async () => {
  const empty = await installProvider({
    install: async () => ({}),
    bundleName: DEFAULT_PROVIDER_BUNDLE,
    bundleRange: DEFAULT_PROVIDER_RANGE,
  });
  assert.equal(empty.ok, false);
  assert.equal(empty.code, INSTALL_CODE.FAILED);
  assert.equal(empty.needRestart, false);
  assert.match(empty.message, /application/);

  const withoutApplication = mapInstallOutcome({ changed: true, stage: 'install', target: 'x' });
  assert.equal(withoutApplication.ok, false);
  assert.equal(withoutApplication.code, INSTALL_CODE.FAILED);

  const unknownApplication = mapInstallOutcome({ application: 'whatever', stage: 'install', target: 'x' });
  assert.equal(unknownApplication.ok, false);
  assert.equal(unknownApplication.code, INSTALL_CODE.FAILED);

  const applied = mapInstallOutcome({ application: 'applied', stage: 'install', target: 'x' });
  assert.equal(applied.ok, true);
  const restartRequired = mapInstallOutcome({ application: 'restart-required', stage: 'install', target: 'x' });
  assert.equal(restartRequired.ok, true);
  assert.equal(restartRequired.needRestart, true);
});

test('an install the host overrode is its own answer, not a generic failure', () => {
  const outcome = mapInstallOutcome({ application: 'overridden', stage: 'install', target: 'x' });
  assert.equal(outcome.ok, false);
  assert.equal(outcome.code, INSTALL_CODE.OVERRIDDEN);
  assert.notEqual(outcome.code, INSTALL_CODE.FAILED);
  assert.match(outcome.message, /被另一层配置覆盖/);
  assert.match(outcome.message, /可能不会生效/);
});

test('a half install is never reported as "已经装上了"', () => {
  // The host says it applied the install, but only ONE of the two official
  // rows is there and no restart is pending: the channel cannot work yet.
  const halfInstalled = detectProviderStatus({
    tools: toolsWith([]),
    plugins: pluginsWith([REGISTRY_ROW]),
    bundles: bundlesWith([]),
  });
  const outcome = describeInstallResult(
    { ok: true, message: '已经装上了', needRestart: false },
    halfInstalled,
  );
  assert.equal(outcome.ok, false);
  assert.equal(outcome.code, INSTALL_CODE.NOT_VERIFIED);
  assert.equal(outcome.verified, false);
  assert.ok(!outcome.message.includes('已经装上了'), 'the user must not be told it is installed');
  assert.match(outcome.message, /装上了一部分/);
  assert.match(outcome.message, /两行官方插件还没都到位/);
});

test('an install that only waits for a restart is not a half install', () => {
  // The host applied the install and says a restart is needed: the rows are
  // expected to appear only after that restart. That is a complete install,
  // so the answer stays a success and keeps the host's wording.
  const halfInstalled = detectProviderStatus({
    tools: toolsWith([]),
    plugins: pluginsWith([REGISTRY_ROW]),
    bundles: bundlesWith([]),
  });
  const outcome = describeInstallResult(
    { ok: true, message: `已经装上了，${RESTART_HINT}`, needRestart: true },
    halfInstalled,
  );
  assert.equal(outcome.ok, true);
  assert.equal(outcome.verified, false);
  assert.ok(!outcome.message.includes('装上了一部分'), 'a pending restart is not a half install');
  assert.ok(outcome.message.includes('已经装上了'));
  assert.ok(outcome.message.includes(RESTART_HINT));
});

test('a failed install keeps the host error code, not not-verified', () => {
  const missing = detectProviderStatus({
    tools: toolsWith([]),
    plugins: pluginsWith([]),
    bundles: bundlesWith([]),
  });
  const failed = describeInstallResult(
    { ok: false, code: INSTALL_CODE.FAILED, message: '安装没有成功（failed）', needRestart: false },
    missing,
  );
  assert.equal(failed.ok, false);
  assert.equal(failed.code, INSTALL_CODE.FAILED);
  assert.equal(failed.verified, false);
});

test('an install that IS verified keeps its own answer', () => {
  const installed = detectProviderStatus({
    tools: toolsWith([]),
    plugins: pluginsWith([REGISTRY_ROW, NATIVE_ROW]),
    bundles: bundlesWith([]),
  });
  const outcome = describeInstallResult(
    { ok: true, message: '已经装上了', needRestart: false },
    installed,
  );
  assert.equal(outcome.ok, true);
  assert.equal(outcome.verified, true);
  assert.equal(outcome.message, '已经装上了');
});

test('an overridden install that is also not verified falls back to not-verified', () => {
  const halfInstalled = detectProviderStatus({
    tools: toolsWith([]),
    plugins: pluginsWith([REGISTRY_ROW]),
    bundles: bundlesWith([]),
  });
  const outcome = describeInstallResult(
    { ok: false, code: INSTALL_CODE.OVERRIDDEN, message: '改动已保留，但被另一层配置覆盖了，可能不会生效', needRestart: false },
    halfInstalled,
  );
  assert.equal(outcome.ok, false);
  assert.equal(outcome.code, INSTALL_CODE.NOT_VERIFIED);
  assert.match(outcome.message, /被另一层配置覆盖/);
  assert.ok(!outcome.message.includes('已经装上了'));
});

test('locateOfficialPackageDir: the profile that holds this plugin wins', () => {
  const existing = new Set([
    'C:/Users/me/.dsh/profiles/desktop/node_modules/dsh-cua-driver-indicator',
    'C:/Users/me/.dsh/profiles/desktop/node_modules/@deepseek-ai/dsh-computer-use',
  ]);
  const found = locateOfficialPackageDir({
    selfDir: 'C:/Users/me/.dsh/profiles/desktop/node_modules/dsh-cua-driver-indicator',
    packageName: '@deepseek-ai/dsh-computer-use',
    dirname: path.dirname,
    join: path.join,
    resolveDir: (candidate) => (existing.has(candidate.replace(/\\/gu, '/')) ? candidate : ''),
    listProfiles: () => ['C:/Users/me/.dsh/profiles/web'],
  });
  assert.equal(found.replace(/\\/gu, '/'), 'C:/Users/me/.dsh/profiles/desktop/node_modules/@deepseek-ai/dsh-computer-use');
});

test('locateOfficialPackageDir: every profile is tried when the own path misses', () => {
  const existing = new Set([
    'C:/Users/me/.dsh/profiles/web/node_modules/@deepseek-ai/dsh-computer-use',
  ]);
  const found = locateOfficialPackageDir({
    selfDir: 'C:/Users/me/.dsh/profiles/desktop/node_modules/dsh-cua-driver-indicator',
    packageName: '@deepseek-ai/dsh-computer-use',
    dirname: path.dirname,
    join: path.join,
    resolveDir: (candidate) => (existing.has(candidate.replace(/\\/gu, '/')) ? candidate : ''),
    listProfiles: () => ['C:/Users/me/.dsh/profiles/desktop', 'C:/Users/me/.dsh/profiles/web'],
  });
  assert.equal(found.replace(/\\/gu, '/'), 'C:/Users/me/.dsh/profiles/web/node_modules/@deepseek-ai/dsh-computer-use');
});

test('locateOfficialPackageDir: nothing found is the empty string, never a guess', () => {
  const found = locateOfficialPackageDir({
    selfDir: 'C:/Users/me/.dsh/profiles/desktop/node_modules/dsh-cua-driver-indicator',
    packageName: '@deepseek-ai/dsh-computer-use',
    dirname: path.dirname,
    join: path.join,
    resolveDir: () => '',
    listProfiles: () => {
      throw new Error('no profiles directory');
    },
  });
  assert.equal(found, '');
});

test('locateOfficialPackageDir: a missing dependency answers empty instead of throwing', () => {
  assert.equal(locateOfficialPackageDir({}), '');
  assert.equal(
    locateOfficialPackageDir({ selfDir: 'C:/x', packageName: '@deepseek-ai/dsh-computer-use' }),
    '',
  );
});

test('mergeReleaseAgeExclude: the host version is added to the existing entry', () => {
  const before = [
    'packages:',
    '  - .',
    'minimumReleaseAgeExclude:',
    "  - '@deepseek-ai/cosmokit@1.9.0'",
    "  - '@deepseek-ai/dsh-computer-use@0.2.2-rc.1 || 0.2.2-rc.3'",
    "  - '@deepseek-ai/dsh-experimental-computer-use-cua-driver-native@0.2.2-rc.1 || 0.2.2-rc.3'",
    '',
  ].join('\n');
  const merged = mergeReleaseAgeExclude(before, OFFICIAL_PACKAGES, '0.2.2-rc.6');
  assert.equal(merged.changed, true);
  assert.ok(merged.text.includes("'@deepseek-ai/dsh-computer-use@0.2.2-rc.1 || 0.2.2-rc.3 || 0.2.2-rc.6'"));
  assert.ok(
    merged.text.includes(
      "'@deepseek-ai/dsh-experimental-computer-use-cua-driver-native@0.2.2-rc.1 || 0.2.2-rc.3 || 0.2.2-rc.6'",
    ),
  );
  // Every unrelated line survives untouched.
  assert.ok(merged.text.includes("  - '@deepseek-ai/cosmokit@1.9.0'"));
  assert.ok(merged.text.startsWith('packages:\n  - .\nminimumReleaseAgeExclude:\n'));
});

test('mergeReleaseAgeExclude: a version that is already allowed is not added twice', () => {
  const before = [
    'minimumReleaseAgeExclude:',
    "  - '@deepseek-ai/dsh-computer-use@0.2.2-rc.5'",
    "  - '@deepseek-ai/dsh-experimental-computer-use-cua-driver-native@0.2.2-rc.5'",
  ].join('\n');
  const merged = mergeReleaseAgeExclude(before, OFFICIAL_PACKAGES, '0.2.2-rc.5');
  assert.equal(merged.changed, false);
  assert.equal(merged.text, before);
});

test('mergeReleaseAgeExclude: a package with no entry gets one', () => {
  const before = ['minimumReleaseAgeExclude:', "  - '@deepseek-ai/cosmokit@1.9.0'", ''].join('\n');
  const merged = mergeReleaseAgeExclude(before, OFFICIAL_PACKAGES, '0.2.2-rc.6');
  assert.equal(merged.changed, true);
  assert.ok(merged.text.includes("  - '@deepseek-ai/dsh-computer-use@0.2.2-rc.6'"));
  assert.ok(merged.text.includes("  - '@deepseek-ai/dsh-experimental-computer-use-cua-driver-native@0.2.2-rc.6'"));
  assert.ok(merged.text.includes("  - '@deepseek-ai/cosmokit@1.9.0'"));
});

test('mergeReleaseAgeExclude: a file it cannot read confidently is left alone', () => {
  const noBlock = ['packages:', '  - .', ''].join('\n');
  assert.deepEqual(mergeReleaseAgeExclude(noBlock, OFFICIAL_PACKAGES, '0.2.2-rc.6'), {
    text: noBlock,
    changed: false,
  });
  assert.deepEqual(mergeReleaseAgeExclude('', OFFICIAL_PACKAGES, '0.2.2-rc.6'), { text: '', changed: false });
  const block = ['minimumReleaseAgeExclude:', "  - '@deepseek-ai/cosmokit@1.9.0'"].join('\n');
  assert.deepEqual(mergeReleaseAgeExclude(block, OFFICIAL_PACKAGES, ''), { text: block, changed: false });
  assert.deepEqual(mergeReleaseAgeExclude(block, [], '0.2.2-rc.6'), { text: block, changed: false });
});

test('the manifest exports the locale files and ships them', () => {
  const manifest = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.equal(manifest.exports['./locale/*.json'], './locale/*.json', 'the locale files must be exported');
  assert.ok(
    (manifest.files || []).some((entry) => String(entry).includes('locale')),
    'the locale files must be in the tarball',
  );
});
