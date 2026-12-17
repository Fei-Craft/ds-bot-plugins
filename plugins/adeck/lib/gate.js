// Activation gate for the upstream Artideck DSH bundle.
//
// The upstream bundle registers an `agent/pre-step` handler that injects an
// `<EXTREMELY_IMPORTANT>` route bootstrap into every top-level session and a
// `skills` provider exposing every bundled skill. DS Bot's per-Bot off
// switches only mask tool prefixes, so this gate wraps the upstream bundle's
// context: sessions the policy denies skip the upstream handler, and artifacts
// mode strips the bootstrap and keeps only the artifacts skills.
const ADECK_SNAPSHOT_KIND = 'plugin:adeck'
const ADECK_SNAPSHOT_FORM = 'snapshot'
const ARTIFACTS_SKILLS = new Set(['adeck-artifacts', 'adeck-interface-craft'])

function isBootstrapMessage(message) {
  const source = message?.source
  return source?.kind === ADECK_SNAPSHOT_KIND && source?.form === ADECK_SNAPSHOT_FORM
}

function stripBootstrap(decision) {
  if (!decision || typeof decision !== 'object' || !Array.isArray(decision.messages)) return decision
  const messages = decision.messages.filter(message => !isBootstrapMessage(message))
  if (messages.length === decision.messages.length) return decision
  return { ...decision, messages }
}

function filterSkillOutput(output) {
  if (Array.isArray(output)) return output.filter(item => ARTIFACTS_SKILLS.has(item?.name))
  if (output && typeof output === 'object' && Array.isArray(output.candidates)) {
    return { ...output, candidates: output.candidates.filter(item => ARTIFACTS_SKILLS.has(item?.name)) }
  }
  return output
}

function wrapSkillProvider(factory) {
  return (control) => {
    const provider = factory(control)
    return {
      ...provider,
      name: provider.name,
      async list(options) {
        return filterSkillOutput(await provider.list(options))
      },
      async get(candidate, options) {
        const name = typeof candidate === 'string' ? candidate : candidate?.name
        if (!ARTIFACTS_SKILLS.has(name)) return undefined
        return provider.get(candidate, options)
      },
    }
  }
}

function wrapSkills(skills) {
  return new Proxy(skills, {
    get(target, prop) {
      if (prop === 'registerProvider') {
        return factory => target.registerProvider(wrapSkillProvider(factory))
      }
      const value = Reflect.get(target, prop, target)
      return typeof value === 'function' ? value.bind(target) : value
    },
  })
}

function hasSkills(deps) {
  if (Array.isArray(deps)) return deps.includes('skills')
  return Boolean(deps && typeof deps === 'object' && 'skills' in deps)
}

/**
 * Build the gated child context handed to the upstream bundle's `apply`.
 * It is a Proxy over the real cordis child context and overrides only `on`
 * and `inject`; every other read passes through untouched, so service
 * resolution and callable services keep their identity.
 */
export function gateCtx(sub, policy, mode) {
  const artifacts = mode === 'artifacts'
  return new Proxy(sub, {
    get(target, prop) {
      if (prop === 'on') {
        return (event, handler, options) => {
          if (event !== 'agent/pre-step' || typeof handler !== 'function') return target.on(event, handler, options)
          const gated = async (args, next) => {
            if (!policy.allow(args?.agent)) return next()
            const decision = await handler(args, next)
            return artifacts ? stripBootstrap(decision) : decision
          }
          return target.on(event, gated, options)
        }
      }
      if (prop === 'inject' && artifacts) {
        return (deps, callback, ...rest) => {
          if (!hasSkills(deps) || typeof callback !== 'function') return target.inject(deps, callback, ...rest)
          return target.inject(deps, (child) => {
            const wrapped = new Proxy(child, {
              get(c, key) {
                return key === 'skills' ? wrapSkills(c.skills) : c[key]
              },
            })
            return callback(wrapped)
          }, ...rest)
        }
      }
      return Reflect.get(target, prop, target)
    },
  })
}

/**
 * Register the upstream bundle as a child fiber under `ctx`, wrapped by the
 * gate. Returns the fiber for disposal.
 */
export function activate(ctx, module, policy, mode) {
  return ctx.plugin({
    name: 'adeck-upstream',
    apply(sub) {
      return module.apply(gateCtx(sub, policy, mode), {})
    },
  })
}

/**
 * DS Bot policy: deny group-chat sessions unless `injectInGroups`, and deny
 * sessions of Bots switched off for this plugin. Any lookup failure allows,
 * matching upstream's default behavior.
 */
export function createDsBotPolicy({ host, injectInGroups }) {
  return {
    allow(agent) {
      try {
        const sessionId = agent?.id ?? agent?.session?.header?.id
        if (!sessionId) return true
        const sc = host.resolveSessionContext?.(sessionId)
        // A room's own session (room.id) resolves to no bot and no room through
        // resolveSessionContext; DS Bot identifies it with roomOf.
        const room = host.rt?.roomOf?.(sessionId)
        if ((sc?.roomId || room) && !injectInGroups) return false
        const botId = sc?.botId
        if (botId) {
          const offFor = host.rt?.state?.plugins?.offFor
          if (Array.isArray(offFor?.['ext:adeck']) && offFor['ext:adeck'].includes(botId)) return false
          if (Array.isArray(offFor?.['dsh:ds-bot-plugin-adeck']) && offFor['dsh:ds-bot-plugin-adeck'].includes(botId)) return false
        }
        return true
      } catch {
        return true
      }
    },
  }
}

/** Plain-DSH policy: allow everything (upstream default behavior). */
export function createAllowAllPolicy() {
  return { allow: () => true }
}
