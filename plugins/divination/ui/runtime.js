// The host hands a UI plugin a small React subset through `ctx.get('react')`.
// Components import from here so nothing has to thread `react` through props, and so
// the subset the host actually provides stays visible in one place.

let react = null

/** @param {any} provided the host's `ctx.get('react')` */
export function bindReact(provided) {
  if (!provided || typeof provided.createElement !== 'function') {
    throw new TypeError('ds-bot-plugin-divination: the host did not provide its React service.')
  }
  react = provided
}

export const h = (...args) => react.createElement(...args)
export const useState = (...args) => react.useState(...args)
export const useEffect = (...args) => react.useEffect(...args)
export const useMemo = (...args) => react.useMemo(...args)
export const useCallback = (...args) => react.useCallback(...args)
export const useRef = (...args) => react.useRef(...args)
