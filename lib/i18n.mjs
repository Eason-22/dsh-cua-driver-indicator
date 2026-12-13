/**
 * The wording of the takeover indicator, in the language the host is in.
 *
 * Pure logic on purpose: no DSH services, no timers, no child process and no
 * import of a host SDK package, so plain node can import this file and the
 * tests can drive it directly.
 *
 * Vocabulary
 *   locale  — the language the host UI is in. It is read from the host's own
 *             locale service when the host has one, and from the browser half
 *             (which always has one) otherwise.
 *   method  — the name of the official operation the host is running, as it
 *             arrives in `cua/operation-submit` (`click`, `typeText`, ...).
 *   action  — what that operation is doing, in words. It is a fact about the
 *             running operation, not a guess.
 *   banner  — the sentence the overlay shows:
 *             `DSH 正在控制电脑 · 会话《<会话标题>》· <动作> · 目标：<目标>`.
 *
 * Every language carries the SAME method keys. A key that a language does not
 * carry falls back to English, and a language the plugin does not know at all
 * falls back to English as well: the banner must always say something true,
 * in a language the user can read.
 */

/** The languages this plugin ships a dictionary for. */
export const SUPPORTED_LOCALES = Object.freeze(['zh', 'en', 'ja', 'de', 'es', 'fr', 'pt', 'ru']);

/** The language every missing key falls back to. */
export const FALLBACK_LOCALE = 'en';

/**
 * The operations a caller can ask for, transcribed from the request schema the
 * `cua` tool accepts (`@deepseek-ai/dsh-cua` 0.3.0-rc.1).
 *
 * `cua_run_code` dispatches the same set from inside a program. The list is
 * hand-copied: see `ACTION_METHODS` for what happens when the host adds one.
 */
export const CALLER_OPERATION_METHODS = Object.freeze([
  'getCapabilities',
  'listApps',
  'findApps',
  'getApp',
  'launchApp',
  'activate',
  'show',
  'listWindows',
  'getState',
  'listActions',
  'getActionSchema',
  'performAction',
  'invoke',
  'toggleMouse',
  'mouseMove',
  'click',
  'setValue',
  'selectText',
  'typeText',
  'paste',
  'pressKey',
  'sendKeyEvent',
  'scroll',
  'drag',
  'screenshot',
]);

/**
 * The operations the host sends by itself, absent from model arguments
 * (transcribed from `NativeOnlyOperations`, `@deepseek-ai/dsh-cua` 0.3.0-rc.1).
 *
 * They are still members of `CuaOperation['method']`, so they arrive in
 * `cua/operation-submit` exactly like the caller's operations and need a word.
 * Hand-copied, like the list above.
 */
export const NATIVE_ONLY_OPERATION_METHODS = Object.freeze([
  'permissionStatus',
  'applicationIcons',
  'requestPermission',
  'openPermissionSettings',
  'getHeldInputs',
  'releaseHeldInputs',
]);

/**
 * Every operation of the official computer-control channel, with an action word.
 *
 * The vocabulary of `CuaOperation` in `@deepseek-ai/dsh-cua`: the caller's
 * operations plus the native-only ones. Both kinds travel through
 * `cua/operation-submit`, so the banner needs a word for both.
 *
 * THIS LIST DOES NOT UPDATE ITSELF. The 31 names below are a frozen constant,
 * transcribed by hand from the official protocol at
 * **`@deepseek-ai/dsh-cua` 0.3.0-rc.1**. `tests/i18n.test.mjs` carries the same
 * 31 names, also transcribed by hand, and the two are compared item by item —
 * so a typo on either side fails, but a NEW operation added by a later host
 * release will NOT enter this table on its own.
 *
 * What happens then: `actionWordFor()` finds no key and returns the language's
 * generic word (`dictionary.defaultAction`). The banner still says something
 * true — "operating the desktop" — it just says it less precisely. Following
 * the protocol is a manual step: on every host upgrade, diff the two lists
 * here against the official request schema and native-only operations, then
 * add the words to all eight dictionaries.
 */
export const ACTION_METHODS = Object.freeze([
  ...CALLER_OPERATION_METHODS,
  ...NATIVE_ONLY_OPERATION_METHODS,
]);

/**
 * The sentence that is sent back when the model touches the desktop without
 * declaring a goal. It is written for the model, so it can act on it.
 */
const GOAL_REQUIRED = {
  zh: '先调用 computer_control_goal 声明本轮目标（不超过 {limit} 字，说清要做什么），用户屏幕上会显示它；声明之后重试这个桌面操作。',
  en: 'Call computer_control_goal first and state this round\'s goal (at most {limit} characters, say what you are about to do); the user sees it on their screen. Then retry this desktop call.',
  ja: '先に computer_control_goal を呼んで今回の目標を宣言してください（{limit} 字以内で、何をするか明記）。ユーザーの画面に表示されます。宣言してから同じ操作をやり直してください。',
  de: 'Rufe zuerst computer_control_goal auf und nenne das Ziel dieser Runde (höchstens {limit} Zeichen, sag, was du vorhast); der Benutzer sieht es auf seinem Bildschirm. Wiederhole danach denselben Desktop-Aufruf.',
  es: 'Llama primero a computer_control_goal y declara el objetivo de esta ronda (como mucho {limit} caracteres, di qué vas a hacer); el usuario lo ve en su pantalla. Después repite la misma operación.',
  fr: 'Appelle d\'abord computer_control_goal et énonce l\'objectif de cette session (au plus {limit} caractères, dis ce que tu vas faire) ; l\'utilisateur le voit à l\'écran. Ensuite, reprends la même opération.',
  pt: 'Chame primeiro computer_control_goal e declare o objetivo desta rodada (no máximo {limit} caracteres, diga o que vai fazer); o usuário vê isso na tela. Depois repita a mesma operação.',
  ru: 'Сначала вызови computer_control_goal и объяви цель этого раунда (не более {limit} символов, скажи, что собираешься делать) — пользователь видит это на экране. Затем повтори тот же вызов.',
};

/** The dictionaries. One entry per supported locale, all with the same keys. */
export const DICTIONARIES = {
  zh: {
    head: 'DSH 正在控制电脑',
    sessionTemplate: '会话《{session}》',
    goalTemplate: '目标：{goal}',
    escHint: 'Esc 停止',
    defaultAction: '正在操作桌面',
    sessionLabels: { main: '主会话', subagent: '子代理', subagentTask: '子代理任务' },
    actions: {
      getCapabilities: '正在查看能力',
      listApps: '正在列出应用',
      findApps: '正在查找应用',
      getApp: '正在选择应用',
      launchApp: '正在启动程序',
      activate: '正在切换程序',
      show: '正在显示窗口',
      listWindows: '正在查看窗口',
      getState: '正在看屏幕',
      listActions: '正在查看可用操作',
      getActionSchema: '正在查看操作说明',
      performAction: '正在执行操作',
      invoke: '正在执行操作',
      toggleMouse: '正在按住鼠标键',
      mouseMove: '正在移动鼠标',
      click: '正在点击',
      setValue: '正在填写内容',
      selectText: '正在选择文本',
      typeText: '正在输入',
      paste: '正在粘贴',
      pressKey: '正在按键',
      sendKeyEvent: '正在发送按键',
      scroll: '正在滚动',
      drag: '正在拖拽',
      screenshot: '正在截图',
      permissionStatus: '正在检查权限',
      applicationIcons: '正在读取应用图标',
      requestPermission: '正在申请权限',
      openPermissionSettings: '正在打开权限设置',
      getHeldInputs: '正在读取按住的按键',
      releaseHeldInputs: '正在释放按住的按键',
    },
  },
  en: {
    head: 'DSH is controlling the computer',
    sessionTemplate: 'Session "{session}"',
    goalTemplate: 'Goal: {goal}',
    escHint: 'Esc stops',
    defaultAction: 'operating the desktop',
    sessionLabels: { main: 'main session', subagent: 'subagent', subagentTask: 'subagent task' },
    actions: {
      getCapabilities: 'checking capabilities',
      listApps: 'listing apps',
      findApps: 'finding apps',
      getApp: 'selecting an app',
      launchApp: 'launching an app',
      activate: 'switching to an app',
      show: 'showing a window',
      listWindows: 'listing windows',
      getState: 'reading the screen',
      listActions: 'listing available actions',
      getActionSchema: 'reading action details',
      performAction: 'performing an action',
      invoke: 'performing an action',
      toggleMouse: 'holding a mouse button',
      mouseMove: 'moving the pointer',
      click: 'clicking',
      setValue: 'setting a value',
      selectText: 'selecting text',
      typeText: 'typing',
      paste: 'pasting',
      pressKey: 'pressing a key',
      sendKeyEvent: 'sending a key',
      scroll: 'scrolling',
      drag: 'dragging',
      screenshot: 'taking a screenshot',
      permissionStatus: 'checking permissions',
      applicationIcons: 'reading app icons',
      requestPermission: 'requesting permission',
      openPermissionSettings: 'opening permission settings',
      getHeldInputs: 'reading held inputs',
      releaseHeldInputs: 'releasing held inputs',
    },
  },
  ja: {
    head: 'DSH がパソコンを操作しています',
    sessionTemplate: 'セッション《{session}》',
    goalTemplate: '目標：{goal}',
    escHint: 'Esc で停止',
    defaultAction: 'デスクトップを操作中',
    sessionLabels: { main: 'メインセッション', subagent: 'サブエージェント', subagentTask: 'サブエージェントの作業' },
    actions: {
      getCapabilities: '機能を確認中',
      listApps: 'アプリ一覧を取得中',
      findApps: 'アプリを探しています',
      getApp: 'アプリを選択中',
      launchApp: 'アプリを起動中',
      activate: 'アプリに切り替えて',
      show: 'ウィンドウを表示中',
      listWindows: 'ウィンドウを確認中',
      getState: '画面を読み取っています',
      listActions: '実行できる操作を確認中',
      getActionSchema: '操作の説明を確認中',
      performAction: '操作を実行中',
      invoke: '操作を実行中',
      toggleMouse: 'マウスボタンを保持中',
      mouseMove: 'マウスを移動中',
      click: 'クリック中',
      setValue: '値を入力中',
      selectText: 'テキストを選択中',
      typeText: '入力中',
      paste: '貼り付け中',
      pressKey: 'キーを押しています',
      sendKeyEvent: 'キーを送信中',
      scroll: 'スクロール中',
      drag: 'ドラッグ中',
      screenshot: 'スクリーンショットを撮っています',
      permissionStatus: '権限を確認しています',
      applicationIcons: 'アプリのアイコンを読み込んでいます',
      requestPermission: '権限を要求しています',
      openPermissionSettings: '権限設定を開いています',
      getHeldInputs: '押されている入力を読み取っています',
      releaseHeldInputs: '押されている入力を解放しています',
    },
  },
  de: {
    head: 'DSH steuert den Computer',
    sessionTemplate: 'Sitzung „{session}“',
    goalTemplate: 'Ziel: {goal}',
    escHint: 'Esc stoppt',
    defaultAction: 'bedient den Desktop',
    sessionLabels: { main: 'Hauptsitzung', subagent: 'Unteragent', subagentTask: 'Unteragent-Aufgabe' },
    actions: {
      getCapabilities: 'prüft die Fähigkeiten',
      listApps: 'listet die Apps auf',
      findApps: 'sucht eine App',
      getApp: 'wählt eine App aus',
      launchApp: 'startet eine App',
      activate: 'wechselt zu einer App',
      show: 'zeigt ein Fenster',
      listWindows: 'listet die Fenster auf',
      getState: 'liest den Bildschirm',
      listActions: 'listet verfügbare Aktionen',
      getActionSchema: 'liest Aktionsdetails',
      performAction: 'führt eine Aktion aus',
      invoke: 'führt eine Aktion aus',
      toggleMouse: 'hält eine Maustaste',
      mouseMove: 'bewegt den Zeiger',
      click: 'klickt',
      setValue: 'setzt einen Wert',
      selectText: 'wählt Text aus',
      typeText: 'tippt',
      paste: 'fügt ein',
      pressKey: 'drückt eine Taste',
      sendKeyEvent: 'sendet einen Tastendruck',
      scroll: 'scrollt',
      drag: 'zieht',
      screenshot: 'nimmt einen Screenshot auf',
      permissionStatus: 'prüft die Berechtigungen',
      applicationIcons: 'liest App-Symbole',
      requestPermission: 'fordert eine Berechtigung an',
      openPermissionSettings: 'öffnet die Berechtigungseinstellungen',
      getHeldInputs: 'liest gehaltene Eingaben',
      releaseHeldInputs: 'gibt gehaltene Eingaben frei',
    },
  },
  es: {
    head: 'DSH está controlando el ordenador',
    sessionTemplate: 'Sesión «{session}»',
    goalTemplate: 'Objetivo: {goal}',
    escHint: 'Esc detiene',
    defaultAction: 'operando el escritorio',
    sessionLabels: { main: 'sesión principal', subagent: 'subagente', subagentTask: 'tarea de subagente' },
    actions: {
      getCapabilities: 'consultando capacidades',
      listApps: 'listando aplicaciones',
      findApps: 'buscando una aplicación',
      getApp: 'seleccionando una aplicación',
      launchApp: 'iniciando una aplicación',
      activate: 'cambiando a una aplicación',
      show: 'mostrando una ventana',
      listWindows: 'listando ventanas',
      getState: 'leyendo la pantalla',
      listActions: 'listando acciones disponibles',
      getActionSchema: 'leyendo los detalles de la acción',
      performAction: 'ejecutando una acción',
      invoke: 'ejecutando una acción',
      toggleMouse: 'manteniendo un botón del ratón',
      mouseMove: 'moviendo el puntero',
      click: 'hace clic',
      setValue: 'estableciendo un valor',
      selectText: 'seleccionando texto',
      typeText: 'escribiendo',
      paste: 'pegando',
      pressKey: 'pulsando una tecla',
      sendKeyEvent: 'enviando una tecla',
      scroll: 'desplazando',
      drag: 'arrastrando',
      screenshot: 'haciendo una captura',
      permissionStatus: 'comprobando permisos',
      applicationIcons: 'leyendo iconos de aplicaciones',
      requestPermission: 'solicitando permiso',
      openPermissionSettings: 'abriendo los ajustes de permisos',
      getHeldInputs: 'leyendo entradas retenidas',
      releaseHeldInputs: 'liberando entradas retenidas',
    },
  },
  fr: {
    head: 'DSH contrôle l\'ordinateur',
    sessionTemplate: 'Session « {session} »',
    goalTemplate: 'Objectif : {goal}',
    escHint: 'Échap arrête',
    defaultAction: 'pilote le bureau',
    sessionLabels: { main: 'session principale', subagent: 'sous-agent', subagentTask: 'tâche de sous-agent' },
    actions: {
      getCapabilities: 'consulte les capacités',
      listApps: 'liste les applications',
      findApps: 'cherche une application',
      getApp: 'sélectionne une application',
      launchApp: 'lance une application',
      activate: 'passe à une application',
      show: 'affiche une fenêtre',
      listWindows: 'liste les fenêtres',
      getState: 'lit l\'écran',
      listActions: 'liste les actions disponibles',
      getActionSchema: 'lit le détail des actions',
      performAction: 'effectue une action',
      invoke: 'effectue une action',
      toggleMouse: 'maintient un bouton de souris',
      mouseMove: 'déplace le pointeur',
      click: 'clique',
      setValue: 'définit une valeur',
      selectText: 'sélectionne du texte',
      typeText: 'tape',
      paste: 'colle',
      pressKey: 'appuie sur une touche',
      sendKeyEvent: 'envoie une touche',
      scroll: 'défile',
      drag: 'fait glisser',
      screenshot: 'prend une capture',
      permissionStatus: 'vérifie les autorisations',
      applicationIcons: 'lit les icônes des applications',
      requestPermission: 'demande une autorisation',
      openPermissionSettings: 'ouvre les réglages d\'autorisation',
      getHeldInputs: 'lit les entrées maintenues',
      releaseHeldInputs: 'relâche les entrées maintenues',
    },
  },
  pt: {
    head: 'O DSH está a controlar o computador',
    sessionTemplate: 'Sessão «{session}»',
    goalTemplate: 'Objetivo: {goal}',
    escHint: 'Esc para',
    defaultAction: 'a operar a área de trabalho',
    sessionLabels: { main: 'sessão principal', subagent: 'subagente', subagentTask: 'tarefa de subagente' },
    actions: {
      getCapabilities: 'a verificar capacidades',
      listApps: 'a listar aplicações',
      findApps: 'a procurar uma aplicação',
      getApp: 'a selecionar uma aplicação',
      launchApp: 'a iniciar uma aplicação',
      activate: 'a mudar para uma aplicação',
      show: 'a mostrar uma janela',
      listWindows: 'a listar janelas',
      getState: 'a ler o ecrã',
      listActions: 'a listar ações disponíveis',
      getActionSchema: 'a ler os detalhes da ação',
      performAction: 'a executar uma ação',
      invoke: 'a executar uma ação',
      toggleMouse: 'a manter um botão do rato premido',
      mouseMove: 'a mover o ponteiro',
      click: 'a clicar',
      setValue: 'a definir um valor',
      selectText: 'a selecionar texto',
      typeText: 'a escrever',
      paste: 'a colar',
      pressKey: 'a premir uma tecla',
      sendKeyEvent: 'a enviar uma tecla',
      scroll: 'a deslocar',
      drag: 'a arrastar',
      screenshot: 'a tirar uma captura',
      permissionStatus: 'verificando permissões',
      applicationIcons: 'lendo ícones de aplicativos',
      requestPermission: 'solicitando permissão',
      openPermissionSettings: 'abrindo as configurações de permissão',
      getHeldInputs: 'lendo entradas mantidas',
      releaseHeldInputs: 'liberando entradas mantidas',
    },
  },
  ru: {
    head: 'DSH управляет компьютером',
    sessionTemplate: 'Сессия «{session}»',
    goalTemplate: 'Цель: {goal}',
    escHint: 'Esc останавливает',
    defaultAction: 'управляет рабочим столом',
    sessionLabels: { main: 'основная сессия', subagent: 'субагент', subagentTask: 'задача субагента' },
    actions: {
      getCapabilities: 'проверяет возможности',
      listApps: 'список приложений',
      findApps: 'ищет приложение',
      getApp: 'выбирает приложение',
      launchApp: 'запускает приложение',
      activate: 'переключается на приложение',
      show: 'показывает окно',
      listWindows: 'список окон',
      getState: 'читает экран',
      listActions: 'список доступных действий',
      getActionSchema: 'читает описание действия',
      performAction: 'выполняет действие',
      invoke: 'выполняет действие',
      toggleMouse: 'удерживает кнопку мыши',
      mouseMove: 'двигает указатель',
      click: 'щёлкает',
      setValue: 'задаёт значение',
      selectText: 'выделяет текст',
      typeText: 'печатает',
      paste: 'вставляет',
      pressKey: 'нажимает клавишу',
      sendKeyEvent: 'отправляет клавишу',
      scroll: 'прокручивает',
      drag: 'перетаскивает',
      screenshot: 'делает снимок экрана',
      permissionStatus: 'проверяет разрешения',
      applicationIcons: 'читает значки приложений',
      requestPermission: 'запрашивает разрешение',
      openPermissionSettings: 'открывает настройки разрешений',
      getHeldInputs: 'читает удерживаемые нажатия',
      releaseHeldInputs: 'отпускает удерживаемые нажатия',
    },
  },
};

/**
 * The locale id to use, or null when the value names no known language.
 *
 * A host may name its locale `zh-CN`, `pt_BR` or `en-US`; the language part
 * is what this plugin ships a dictionary for.
 *
 * @param {unknown} value the locale id the host reported
 * @returns {string|null} a supported locale id, or null
 */
export function normalizeLocale(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim().toLowerCase();
  if (trimmed === '') return null;
  const language = trimmed.split(/[-_]/u)[0];
  return SUPPORTED_LOCALES.includes(language) ? language : null;
}

/**
 * The dictionary of one locale, with every missing key filled from English.
 *
 * The fallback is applied per key, so a language that lacks one action word
 * still shows its own words everywhere else.
 *
 * @param {unknown} locale the locale id
 * @returns {object} the dictionary to use
 */
export function dictionaryFor(locale) {
  const id = normalizeLocale(locale) ?? FALLBACK_LOCALE;
  return resolveDictionary(DICTIONARIES[id] ?? DICTIONARIES[FALLBACK_LOCALE], id);
}

/**
 * One dictionary with every missing key filled from English.
 *
 * The merge is the rule the banner relies on: a language that lacks one
 * action word still shows its own words everywhere else, and the word it
 * lacks is the English one.
 *
 * @param {object} own the dictionary of the language
 * @param {unknown} locale the locale id
 * @returns {object} the dictionary to use
 */
export function resolveDictionary(own, locale) {
  const fallback = DICTIONARIES[FALLBACK_LOCALE];
  const actions = { ...fallback.actions };
  for (const method of ACTION_METHODS) {
    const word = own?.actions?.[method];
    if (typeof word === 'string' && word.trim() !== '') actions[method] = word;
  }
  return {
    ...fallback,
    ...(own ?? {}),
    actions,
    sessionLabels: { ...fallback.sessionLabels, ...(own?.sessionLabels ?? {}) },
  };
}

/**
 * The action word of one official operation, in the host's language.
 *
 * An operation nobody mapped falls back to the language's generic word: the
 * banner never shows an English method name and never leaves the segment
 * empty.
 *
 * @param {unknown} method the operation name
 * @param {unknown} locale the locale id
 * @returns {string} never empty
 */
export function actionWordFor(method, locale) {
  const dictionary = dictionaryFor(locale);
  if (typeof method !== 'string') return dictionary.defaultAction;
  const trimmed = method.trim();
  if (trimmed === '') return dictionary.defaultAction;
  const word = dictionary.actions[trimmed];
  return typeof word === 'string' && word.trim() !== '' ? word : dictionary.defaultAction;
}

/**
 * The label the banner gives a session that has no usable title.
 *
 * @param {string} kind one of `main`, `subagent`, `subagentTask`
 * @param {unknown} locale the locale id
 * @returns {string} never empty
 */
export function sessionLabelFor(kind, locale) {
  const dictionary = dictionaryFor(locale);
  const label = dictionary.sessionLabels[kind];
  return typeof label === 'string' && label.trim() !== '' ? label : dictionary.sessionLabels.main;
}

/**
 * Build the banner sentence.
 *
 * The sentence names who is driving the desktop, what is being done right now
 * and, when there is one, what the goal is. The action segment is always
 * there — it is a fact about the running operation. A missing goal drops its
 * whole segment instead of leaving an empty "Goal:" behind.
 *
 * @param {object} parts the segments
 * @param {unknown} locale the locale id
 * @param {string} [parts.head] the leading text
 * @param {string} [parts.session] the session identity
 * @param {string} [parts.action] the action word
 * @param {string|null} [parts.goal] the current goal
 * @param {string} [parts.goalTemplate] the goal segment template
 * @returns {string}
 */
export function composeBanner(parts, locale) {
  const dictionary = dictionaryFor(locale);
  const head = typeof parts?.head === 'string' && parts.head.trim() !== '' ? parts.head.trim() : dictionary.head;
  const session = typeof parts?.session === 'string' && parts.session.trim() !== ''
    ? parts.session.trim()
    : sessionLabelFor('main', locale);
  const action = typeof parts?.action === 'string' && parts.action.trim() !== '' ? parts.action.trim() : dictionary.defaultAction;
  const sessionSegment = dictionary.sessionTemplate.includes('{session}')
    ? dictionary.sessionTemplate.replace('{session}', () => session)
    : `${dictionary.sessionTemplate} ${session}`;
  let text = `${head} · ${sessionSegment} · ${action}`;
  const goal = typeof parts?.goal === 'string' ? parts.goal.trim() : '';
  if (goal === '') return text;
  const pattern = typeof parts?.goalTemplate === 'string' && parts.goalTemplate.trim() !== ''
    ? parts.goalTemplate
    : dictionary.goalTemplate;
  // A function replacer keeps a `$&` inside the goal from being interpreted.
  const segment = pattern.includes('{goal}') ? pattern.replace('{goal}', () => goal) : `${pattern}${goal}`;
  return `${text} · ${segment}`;
}

/**
 * The hint that tells the user how to stop, in the host's language.
 *
 * It is shown next to the banner, so it is worded separately from the banner
 * itself: the banner says what is happening, the hint says how to stop it.
 *
 * @param {unknown} locale the locale id
 * @returns {string} never empty
 */
export function escHintFor(locale) {
  const dictionary = dictionaryFor(locale);
  const hint = dictionary.escHint;
  return typeof hint === 'string' && hint.trim() !== '' ? hint.trim() : 'Esc';
}

/**
 * The message the model gets when it touches the desktop without a goal.
 *
 * @param {unknown} locale the locale id
 * @param {number} limit the configured goal length
 * @returns {string} never empty
 */
export function goalRequiredMessage(locale, limit) {
  const id = normalizeLocale(locale) ?? FALLBACK_LOCALE;
  const text = GOAL_REQUIRED[id] ?? GOAL_REQUIRED[FALLBACK_LOCALE];
  return text.replace('{limit}', () => String(limit));
}
