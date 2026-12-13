/**
 * dsh-cua-driver-indicator browser half.
 *
 * The host half (`lib/index.js`) draws the takeover banner for DSH's official
 * computer-control channel, and the banner follows the language of the host.
 * The host asks its own locale service first; a host that has none leaves the
 * banner in English, and this half closes that gap: the browser always knows
 * which language the user is reading, so it reads it and reports it to the
 * host half.
 *
 * That is the whole job of this file. It draws nothing, it asks the user
 * nothing, and it registers no slot.
 *
 * The file stays because `package.json` publishes it as the client half
 * (`dsh.client.platform = 'web'`, `exports['./client'] = './client.js'`).
 */
;(function () {
  'use strict'

  /**
   * The route the host half listens on.
   *
   * The path carries no leading slash on purpose: the page resolves it against
   * the application root, which arrives at the same URL the host registered.
   * (`/api/` is just the prefix this plugin picked for its route — plugin
   * routes are matched by URL path, not restricted to `/api/`.)
   */
  var LOCALE_ROUTE = 'api/__dsh_cua_indicator/locale'

  /**
   * The language the client is in, or null when it cannot be read.
   *
   * The locale service is optional and its shape differs between hosts, so
   * every reading is defensive: a client that cannot answer leaves the host
   * in its own language. The shapes that are known are
   * `getLocale() -> { locale: 'zh-CN' }` and
   * `getSnapshot() -> { active: 'zh-CN' }`.
   *
   * @param {object} ctx the client context
   * @returns {string|null}
   */
  function readLocale(ctx) {
    var service = null
    try {
      service = ctx && ctx.locale ? ctx.locale : null
    } catch (error) {
      service = null
    }
    if (service) {
      if (typeof service.getLocale === 'function') {
        try {
          var snapshot = service.getLocale()
          var raw = typeof snapshot === 'string' ? snapshot : (snapshot && snapshot.locale)
          if (typeof raw === 'string' && raw !== '') return raw
        } catch (error) {
          /* the snapshot is a nicety: fall through to the other reading */
        }
      }
      if (typeof service.getSnapshot === 'function') {
        try {
          var state = service.getSnapshot()
          var active = state && state.active
          if (typeof active === 'string' && active !== '') return active
        } catch (error) {
          /* the host keeps its own language when the client cannot answer */
        }
      }
      if (typeof service.locale === 'string' && service.locale !== '') return service.locale
    }
    // The browser always knows which language the user is reading.
    try {
      if (typeof navigator !== 'undefined' && navigator && typeof navigator.language === 'string' && navigator.language !== '') {
        return navigator.language
      }
    } catch (error) {
      /* no navigator: the host keeps its own language */
    }
    return null
  }

  /**
   * Report the language to the host half.
   *
   * @param {string} locale the language the client is in
   */
  function report(locale) {
    try {
      fetch(LOCALE_ROUTE, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ locale: locale }),
      }).catch(function () {
        /* the host may not be listening: the banner then keeps its language */
      })
    } catch (error) {
      /* the same: a report that cannot be made is not a failure of the page */
    }
  }

  window.__ModuleLoader__.load({
    id: 'dsh-cua-driver-indicator',
    factory() {
      return {
        inject: ['locale'],
        /**
         * Report the language once, and again whenever it changes.
         *
         * `apply` returns nothing: a host that treats a return value as a
         * disposer must not receive one.
         *
         * @param {any} ctx the client context
         */
        apply(ctx) {
          var locale = readLocale(ctx)
          if (locale !== null) report(locale)
          var service = null
          try {
            service = ctx && ctx.locale ? ctx.locale : null
          } catch (error) {
            service = null
          }
          if (service && typeof service.subscribe === 'function') {
            try {
              service.subscribe(function () {
                var next = readLocale(ctx)
                if (next !== null) report(next)
              })
            } catch (error) {
              /* a client that cannot be watched simply reports once */
            }
          }
        },
      }
    },
  })
})()
