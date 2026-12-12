/**
 * dsh-cua-driver-indicator browser half.
 *
 * This plugin used to draw a blocking overlay asking the user to install
 * DSH's official computer-control channel. That overlay could lock the whole
 * app when the channel was merely out of date, so it is gone: the host half
 * (`lib/index.js`) now aligns the official packages to the host version by
 * itself, and nothing is ever drawn in the browser.
 *
 * The file stays because `package.json` publishes it as the client half
 * (`dsh.client.platform = 'web'`, `exports['./client'] = './client.js'`).
 * It registers no slot and asks for no service.
 */
;(function () {
  'use strict'

  window.__ModuleLoader__.load({
    id: 'dsh-cua-driver-indicator',
    factory() {
      return {
        inject: [],
        apply() {},
      }
    },
  })
})()
