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
export const ARTIFACTS_SKILLS = new Set(['adeck-artifacts', 'adeck-interface-craft'])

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

function isObjectLike(value) {
  return (typeof value === 'object' && value !== null) || typeof value === 'function'
}

const wrappedSkills = new WeakMap()

function wrapSkills(skills) {
  // The skills service is an optional dependency: it can be absent, or not a
  // service object at all. A Proxy over a primitive throws, so only wrap a real
  // object, and keep one wrapper per service so its identity stays stable.
  if (!isObjectLike(skills)) return skills
  const cached = wrappedSkills.get(skills)
  if (cached) return cached
  const wrapped = new Proxy(skills, {
    get(target, prop) {
      if (prop === 'registerProvider') {
        const register = Reflect.get(target, prop, target)
        if (typeof register !== 'function') return register
        return factory => register.call(target, wrapSkillProvider(factory))
      }
      const value = Reflect.get(target, prop, target)
      return typeof value === 'function' ? value.bind(target) : value
    },
  })
  wrappedSkills.set(skills, wrapped)
  return wrapped
}

/**
 * Build the gated child context handed to the upstream bundle's `apply`.
 * It is a Proxy over the real cordis child context and overrides `on`, `once`,
 * `get`, `inject`, `plugin`, child-context helpers (`extend`, `isolate`,
 * `intercept`), and, in artifacts mode, `skills`; every other read passes
 * through untouched, so service resolution and callable services keep their
 * identity.
 *
 * `inject` and `plugin` hand the same gate to the contexts they create, in
 * every mode: upstream cannot escape the policy by registering its
 * `agent/pre-step` handler inside an injected callback, a single-argument
 * `inject(deps)` child context, an object-spec `inject(deps, { apply })`, or
 * a nested plugin, nor read an unwrapped `skills` service via `get('skills')`.
 */
export function gateCtx(sub, policy, mode, gateOptions = {}) {
  const artifacts = mode === 'artifacts'
  // One wrapper per plugin spec keeps cordis' plugin registry keyed the same
  // way for repeated `plugin()` calls of the same spec.
  const specs = gateOptions.specs ?? new WeakMap()
  const gateChild = child => (isObjectLike(child) ? gateCtx(child, policy, mode, { specs }) : child)

  function gatePreStep(handler) {
    return async (args, next) => {
      if (!policy.allow(args?.agent)) return next()
      const decision = await handler(args, next)
      return artifacts ? stripBootstrap(decision) : decision
    }
  }

  function gateSpec(spec) {
    if (spec === null || (typeof spec !== 'function' && typeof spec !== 'object')) return spec
    const cached = specs.get(spec)
    if (cached) return cached
    let wrapped
    if (typeof spec === 'function') {
      // Cordis constructs a plugin that has a prototype, so both traps matter.
      wrapped = new Proxy(spec, {
        apply: (target, thisArg, args) => Reflect.apply(target, thisArg, [gateChild(args[0]), ...args.slice(1)]),
        construct: (target, args, newTarget) => Reflect.construct(target, [gateChild(args[0]), ...args.slice(1)], newTarget),
      })
    } else if (typeof spec.apply === 'function') {
      // Keep the spec's prototype and metadata (`name`, `inject`, `Config`)
      // reachable, and override only the callback cordis invokes.
      wrapped = Object.create(spec, {
        apply: { value: (child, ...rest) => spec.apply(gateChild(child), ...rest), writable: true, enumerable: true, configurable: true },
      })
    } else {
      return spec
    }
    specs.set(spec, wrapped)
    return wrapped
  }

  return new Proxy(sub, {
    get(target, prop) {
      if (prop === 'on') {
        return (event, handler, ...rest) => {
          if (event !== 'agent/pre-step' || typeof handler !== 'function') {
            return target.on(event, handler, ...rest)
          }
          return target.on(event, gatePreStep(handler), ...rest)
        }
      }
      if (prop === 'once') {
        const once = Reflect.get(target, prop, target)
        if (typeof once !== 'function') return once
        return (event, handler, ...rest) => {
          if (event !== 'agent/pre-step' || typeof handler !== 'function') {
            return once.call(target, event, handler, ...rest)
          }
          return once.call(target, event, gatePreStep(handler), ...rest)
        }
      }
      if (prop === 'get') {
        const get = Reflect.get(target, prop, target)
        if (typeof get !== 'function') return get
        return (key, ...rest) => {
          const value = get.call(target, key, ...rest)
          return artifacts && key === 'skills' ? wrapSkills(value) : value
        }
      }
      if (prop === 'inject') {
        return (...args) => {
          if (args.length <= 1 || args[1] === undefined) {
            return gateChild(target.inject(...args))
          }
          const [deps, spec, ...rest] = args
          return target.inject(deps, gateSpec(spec), ...rest)
        }
      }
      if (prop === 'plugin') {
        return (spec, ...rest) => target.plugin(gateSpec(spec), ...rest)
      }
      if (prop === 'extend' || prop === 'isolate' || prop === 'intercept') {
        const derive = Reflect.get(target, prop, target)
        if (typeof derive !== 'function') return derive
        return (...args) => gateChild(derive.apply(target, args))
      }
      if (prop === 'skills' && artifacts) {
        return wrapSkills(Reflect.get(target, prop, target))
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
 * DS Bot policy (fail-closed): only allow sessions owned by a known Bot that is
 * not switched off for this plugin (and deny group-chat sessions unless
 * `injectInGroups` is enabled). Non-Bot / unknown sessions and lookup errors
 * are denied.
 */
export function createDsBotPolicy({ host, injectInGroups, log } = {}) {
  return {
    allow(agent) {
      try {
        const sessionId = agent?.id ?? agent?.session?.header?.id
        if (!sessionId) return false
        const sc = host?.resolveSessionContext?.(sessionId)
        // A room's own session (room.id) resolves to no bot and no room through
        // resolveSessionContext; DS Bot identifies it with roomOf.
        const room = host?.rt?.roomOf?.(sessionId)
        const isGroup = Boolean(sc?.roomId || room)
        if (isGroup && !injectInGroups) return false
        const botId = typeof sc?.botId === 'string' && sc.botId.length > 0 ? sc.botId : null
        if (!botId) {
          // Only a verified group room session with explicit `injectInGroups`
          // has no single botId; all other non-Bot / unknown sessions fail closed.
          return Boolean(room && injectInGroups)
        }
        const offFor = host?.rt?.state?.plugins?.offFor
        if (Array.isArray(offFor?.['ext:adeck']) && offFor['ext:adeck'].includes(botId)) return false
        if (Array.isArray(offFor?.['dsh:ds-bot-plugin-adeck']) && offFor['dsh:ds-bot-plugin-adeck'].includes(botId)) return false
        return true
      } catch (error) {
        try {
          log?.('warn', `Artideck policy lookup failed: ${error?.message ?? error}`)
        } catch {
          // logging must never break policy evaluation
        }
        return false
      }
    },
  }
}

/** Plain-DSH policy: allow everything (upstream default behavior). */
export function createAllowAllPolicy() {
  return { allow: () => true }
}
