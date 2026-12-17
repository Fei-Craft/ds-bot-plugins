// Browser-safe replacement for `node:crypto`'s `randomInt`, used by `divination.mjs`
// for coin tosses. Same contract: a uniform integer in [0, max).

/**
 * @param {number} max exclusive upper bound, a positive integer
 * @returns {number}
 */
export function randomInt(max) {
  if (!Number.isInteger(max) || max <= 0) throw new RangeError('max must be a positive integer');
  if (max === 1) return 0;
  const source = globalThis.crypto;
  if (!source || typeof source.getRandomValues !== 'function') {
    throw new Error('A secure random source is required to cast coins.');
  }
  // Rejection sampling keeps the distribution uniform; a plain modulo would
  // favour the low end whenever 2^32 is not a multiple of max.
  const limit = Math.floor(0x1_0000_0000 / max) * max;
  const buffer = new Uint32Array(1);
  let value = 0;
  do {
    source.getRandomValues(buffer);
    value = buffer[0];
  } while (value >= limit);
  return value % max;
}
