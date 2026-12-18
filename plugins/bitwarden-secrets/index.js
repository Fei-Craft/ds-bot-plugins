// DS Bot official Bitwarden / Vaultwarden secret provider plugin.
// It registers one native DS Bot plugin whose mount adds the generic secret
// provider driver to the host through `host.registerSecretProvider(driver)`.
import {
  BITWARDEN_CONFIG_FIELDS,
  BITWARDEN_KIND,
  BITWARDEN_LABEL,
  BITWARDEN_REFERENCE_HINT,
  BITWARDEN_REFERENCE_PREFIX,
  createBitwardenDriver,
} from './bitwarden.js'

export const name = 'ds-bot-bitwarden-secrets'

export const BITWARDEN_SECRET_PROVIDER = Object.freeze({
  kind: BITWARDEN_KIND,
  label: BITWARDEN_LABEL,
  referencePrefix: BITWARDEN_REFERENCE_PREFIX,
  referenceHint: BITWARDEN_REFERENCE_HINT,
  configFields: BITWARDEN_CONFIG_FIELDS,
})

export function createBitwardenPluginDescriptor() {
  return {
    id: 'ext:bitwarden-secrets',
    name: 'Bitwarden Secrets',
    description: 'Bitwarden / Vaultwarden external secret provider for DS Bot (bw:// references).',
    version: '0.1.0',
    category: 'tools',
    packageName: 'ds-bot-bitwarden-secrets',
    supportsPerBot: false,
    mount(host) {
      if (typeof host?.registerSecretProvider !== 'function') {
        throw new Error('This DS Bot host does not support secret provider plugins (ds-bot >= 0.4.13 is required).')
      }
      const dispose = host.registerSecretProvider(createBitwardenDriver())
      return { dispose: () => dispose?.() }
    },
  }
}

function pluginsOf(ctx) {
  try {
    return typeof ctx.get === 'function' ? ctx.get('dsBotPlugins') : ctx.dsBotPlugins
  } catch {
    return undefined
  }
}

function register(ctx) {
  const service = pluginsOf(ctx)
  if (!service || typeof service.registerPlugin !== 'function') return undefined
  return service.registerPlugin(createBitwardenPluginDescriptor())
}

export function apply(ctx) {
  let activeService
  let unregister
  // A hot-reloaded host swaps the dsBotPlugins instance: the registration that
  // belongs to the old instance has to go before the new one is registered.
  const sync = () => {
    const service = pluginsOf(ctx)
    if (service === activeService) return
    unregister?.()
    unregister = undefined
    activeService = service
    unregister = register(ctx)
  }
  sync()
  ctx.on?.('internal/service', (key) => {
    if (key === 'dsBotPlugins') sync()
  })
  ctx.effect(() => () => {
    unregister?.()
    unregister = undefined
    activeService = undefined
  })
}
