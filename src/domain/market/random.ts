import { ValidationError } from '../errors';

const UINT32_RANGE = 4_294_967_296;
const UINT32_MASK = 0xffffffff;

function normalizeState(state: number): number {
  if (!Number.isSafeInteger(state) || state < 0 || state > UINT32_MASK) {
    throw new ValidationError('RNG state must be an unsigned 32-bit integer.');
  }
  return state === 0 ? 0x6d2b79f5 : state >>> 0;
}

export function seedFromString(value: string): number {
  if (!value.trim()) {
    throw new ValidationError('RNG seed text cannot be empty.');
  }

  let hash = 0x811c9dc5;
  for (const character of value) {
    hash ^= character.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 0x01000193);
  }
  return normalizeState(hash >>> 0);
}

export interface RandomResult {
  value: number;
  state: number;
}

export function nextRandom(state: number): RandomResult {
  let next = normalizeState(state);
  next ^= next << 13;
  next ^= next >>> 17;
  next ^= next << 5;
  next >>>= 0;
  return {
    value: next / UINT32_RANGE,
    state: next,
  };
}

export interface NormalResult {
  value: number;
  state: number;
}

export function nextStandardNormal(state: number): NormalResult {
  const first = nextRandom(state);
  const second = nextRandom(first.state);
  const uniform = Math.max(first.value, Number.EPSILON);
  const magnitude = Math.sqrt(-2 * Math.log(uniform));
  const angle = 2 * Math.PI * second.value;
  return {
    value: magnitude * Math.cos(angle),
    state: second.state,
  };
}
