// DS Bot compat layer for Artideck.
//
// Fetches the latest upstream Artideck release with Git, verifies its DSH
// bundle contract, and activates it behind per-Bot / group-chat gating. The
// upstream bundle drives its own CLI (skills/artifacts/app/ryugi.cjs); nothing
// upstream is vendored here.
import { activate, createAllowAllPolicy, createDsBotPolicy } from './lib/gate.js'
import { createRunner, defaultCacheDir, MAX_CHECK_INTERVAL_HOURS, REPO } from './lib/upstream.js'

export const name = 'ds-bot-plugin-adeck'
// Cordis does not understand `{ optional: [...] }` (it resolves as a service
// named "optional" and leaves the plugin pending), so the optional DS Bot
// plugin host is looked up through `ctx.get('dsBotPlugins')` and the
// `internal/service` event instead.
export const inject = []

const NATIVE_ID = 'ext:adeck'
const DEFAULT_MODE = 'artifacts'
const DEFAULT_VERSION = 'latest'
const DEFAULT_CHECK_HOURS = 24

const DESCRIPTION = 'Compatibility layer for Artideck: fetches the latest upstream Artideck release with Git, '
  + 'verifies it before loading, and activates its DSH bundle (skills, route bootstrap and artifacts). '
  + 'Bootstrap only applies to Bots with this plugin enabled; group chats are skipped by default. '
  + 'Artideck is licensed under the Artideck License 1.1; this repository contains none of its files.'
const LOCALES = {
  zh: {
    name: 'Artideck (兼容层)',
    description: 'Artideck 兼容层：在本机用 Git 拉取上游 Artideck 最新发布并校验后加载，启用其 DSH 插件（技能、route 引导与 artifacts）。'
      + '仅对启用本插件的 Bot 生效，默认跳过群聊。需要 Git 与 Node.js。上游采用 Artideck License 1.1，本仓库不包含其文件。',
  },
}

function loggerOf(ctx) {
  const base = ctx?.logger
  return (level, message) => {
    try {
      const fn = base?.[level]
      if (typeof fn === 'function') fn.call(base, message)
    } catch {
      // logging must never break activation
    }
  }
}

function normalizeConfig(config = {}) {
  const cfg = config && typeof config === 'object' ? config : {}
  const rawVersion = typeof cfg.version === 'string' ? cfg.version.trim() : ''
  return {
    mode: cfg.mode === 'full' ? 'full' : DEFAULT_MODE,
    version: rawVersion ? rawVersion.replace(/^v(?=\d+\.\d+\.\d+$)/i, '') : DEFAULT_VERSION,
    injectInGroups: cfg.injectInGroups === true,
    checkIntervalHours: Number.isFinite(cfg.checkIntervalHours) && cfg.checkIntervalHours > 0
      ? Math.min(cfg.checkIntervalHours, MAX_CHECK_INTERVAL_HOURS)
      : DEFAULT_CHECK_HOURS,
    cacheDir: typeof cfg.cacheDir === 'string' && cfg.cacheDir.trim() ? cfg.cacheDir.trim() : defaultCacheDir(),
  }
}

export function apply(ctx, rawConfig = {}, deps = {}) {
  const config = normalizeConfig(rawConfig)
  const log = loggerOf(ctx)
  const makeRunner = deps.createRunner ?? createRunner
  const mountUpstream = deps.activate ?? activate
  let runner = null
  let nativeOff = null
  let disposed = false
  let plain = false
  let mountToken = 0
  let pendingStop = Promise.resolve()

  const waitForPendingStops = async (shouldAbort) => {
    while (true) {
      if (shouldAbort()) return false
      const wait = pendingStop
      await wait
      if (shouldAbort()) return false
      if (pendingStop === wait) return true
    }
  }

  const startRunner = async (policy, expectedToken = null, { expectPlain = false } = {}) => {
    const shouldAbort = () => disposed
      || (expectedToken !== null && mountToken !== expectedToken)
      || (expectPlain && (!plain || Boolean(nativeOff)))
    if (!(await waitForPendingStops(shouldAbort))) return null
    if (runner) {
      runner.setPolicy(policy)
      return runner
    }
    runner = makeRunner({
      policy,
      version: config.version,
      checkIntervalHours: config.checkIntervalHours,
      cacheDir: config.cacheDir,
      log,
      activate: (module, activePolicy) => {
        const fiber = mountUpstream(ctx, module, activePolicy, config.mode)
        Promise.resolve().then(() => fiber?.await?.()).catch(error => {
          log('warn', `Artideck bundle failed to start: ${error?.message ?? error}`)
        })
        return fiber
      },
    })
    try {
      Promise.resolve(runner.start?.()).catch((error) => {
        log('warn', `Artideck runner failed to start: ${error?.message ?? error}`)
      })
    } catch (error) {
      log('warn', `Artideck runner failed to start: ${error?.message ?? error}`)
    }
    return runner
  }

  const stopRunner = () => {
    if (!runner) return pendingStop
    const previous = runner
    runner = null
    let stopResult
    try {
      stopResult = previous.stop?.()
    } catch (error) {
      log('warn', `Artideck runner failed to stop: ${error?.message ?? error}`)
      return pendingStop
    }
    const done = Promise.resolve(stopResult).catch((error) => {
      log('warn', `Artideck runner failed to stop: ${error?.message ?? error}`)
    })
    pendingStop = pendingStop.then(() => done)
    return pendingStop
  }

  const nativeDescriptor = {
    id: NATIVE_ID,
    name: 'Artideck (compat)',
    description: DESCRIPTION,
    category: 'dev',
    packageName: 'ds-bot-plugin-adeck',
    toolPrefixes: [],
    locales: LOCALES,
    async mount(host) {
      const token = ++mountToken
      if (plain) {
        plain = false
        stopRunner()
      }
      const policy = createDsBotPolicy({ host, injectInGroups: config.injectInGroups, log })
      const dispose = () => {
        if (mountToken !== token) return
        mountToken += 1
        return stopRunner()
      }
      host.onDispose?.(dispose)
      await startRunner(policy, token)
      return { dispose }
    },
  }

  const serviceOf = (key) => {
    try {
      return ctx.get?.(key)
    } catch {
      return undefined
    }
  }

  const register = () => {
    if (disposed || nativeOff) return
    const service = serviceOf('dsBotPlugins')
    if (!service) return
    // A plain allow-all runner must not outlive the arrival of the DS Bot
    // plugin host: stop it here so `pendingStop` records its async disposal and
    // the subsequent native `mount()` awaits full teardown before starting.
    if (plain) {
      plain = false
      stopRunner()
    }
    nativeOff = service.registerPlugin(nativeDescriptor)
  }

  // Plain DSH fallback: no DS Bot plugin host by the time the app is ready.
  // If `dsBotPlugins` shows up later, `register()` stops the plain runner and
  // mounts the native plugin, which starts the runner with the DS Bot policy.
  let appReadyHooked = false
  const startPlain = () => {
    if (disposed || nativeOff || runner || plain) return
    plain = true
    void startRunner(createAllowAllPolicy(), null, { expectPlain: true }).then((started) => {
      if (started) {
        log('info', 'Artideck compat: DS Bot plugin host not found, running in plain DSH mode')
      }
    }).catch((error) => {
      log('warn', `Artideck plain DSH start failed: ${error?.message ?? error}`)
    })
  }
  const hookAppReady = () => {
    if (disposed || nativeOff || appReadyHooked) return
    const appReady = serviceOf('appReady')
    if (typeof appReady?.onReady !== 'function') return
    appReadyHooked = true
    ctx.effect(() => appReady.onReady(startPlain))
  }

  register()
  hookAppReady()
  ctx.on?.('internal/service', (key) => {
    if (key === 'dsBotPlugins') register()
    if (key === 'appReady') hookAppReady()
  })

  ctx.effect(() => () => {
    disposed = true
    mountToken += 1
    try { nativeOff?.() } catch { /* ignore */ }
    nativeOff = null
    return stopRunner()
  })
}

export { REPO }
