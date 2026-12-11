/**
 * IRON VECTOR (`krunked-ftl`) — Pure Deterministic PRNG & State Hash.
 *
 * Uses Mulberry32 over explicit immutable `SimRngState` records and FNV-1a 32-bit
 * hashing with zero ambient mutable RNG state or wall-clock access.
 */

import type { SimRngState } from '../contracts';

export function createRng(seed: number): SimRngState {
  const normalized = (Math.trunc(seed) >>> 0) || 0x9e3779b9;
  return { seed: normalized, state: normalized, calls: 0 };
}

export function nextFloat(rng: SimRngState): { readonly value: number; readonly rng: SimRngState } {
  const nextState = (rng.state + 0x6d2b79f5) >>> 0;
  let t = nextState;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  const value = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  return {
    value,
    rng: { seed: rng.seed, state: nextState, calls: rng.calls + 1 },
  };
}

export function nextInt(
  rng: SimRngState,
  minInclusive: number,
  maxInclusive: number,
): { readonly value: number; readonly rng: SimRngState } {
  if (maxInclusive <= minInclusive) {
    return { value: minInclusive, rng };
  }
  const step = nextFloat(rng);
  const span = maxInclusive - minInclusive + 1;
  return {
    value: minInclusive + Math.floor(step.value * span),
    rng: step.rng,
  };
}

export function rollPercent(
  rng: SimRngState,
  chancePct: number,
): { readonly hit: boolean; readonly rng: SimRngState } {
  if (chancePct <= 0) return { hit: false, rng };
  if (chancePct >= 100) return { hit: true, rng };
  const step = nextFloat(rng);
  return {
    hit: step.value * 100 < chancePct,
    rng: step.rng,
  };
}

export function fnv1a32(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}
