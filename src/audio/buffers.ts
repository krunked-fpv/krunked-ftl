/**
 * IRON VECTOR (`krunked-ftl`) — Seeded procedural noise, crackle & reverb buffers (zero audio files).
 */

function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createNoiseBuffer(ctx: BaseAudioContext, seconds: number = 2): AudioBuffer {
  const rnd = seededRandom(0x1f2e3d);
  const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * seconds), ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i += 1) data[i] = rnd() * 2 - 1;
  return buffer;
}

/** Irregular ember pops over a faint low roar: reads as "something is burning" rather than as static. */
export function createCrackleBuffer(ctx: BaseAudioContext, seconds: number = 3.2): AudioBuffer {
  const rnd = seededRandom(0xf12e);
  const sr = ctx.sampleRate;
  const buffer = ctx.createBuffer(1, Math.floor(sr * seconds), sr);
  const data = buffer.getChannelData(0);
  let roar = 0;
  for (let i = 0; i < data.length; i += 1) {
    roar += 0.02 * (rnd() * 2 - 1 - roar);
    data[i] = roar * 1.2;
  }
  const pops = Math.floor(seconds * 22);
  for (let p = 0; p < pops; p += 1) {
    const len = Math.floor(sr * (0.002 + rnd() * 0.009));
    const start = Math.floor(rnd() * Math.max(1, data.length - len));
    const amp = 0.15 + 0.85 * Math.pow(rnd(), 3);
    for (let i = 0; i < len; i += 1) {
      data[start + i] = (data[start + i] ?? 0) + (rnd() * 2 - 1) * amp * Math.exp((-5 * i) / len);
    }
  }
  return buffer;
}

/** Seamlessly looping brown noise: the raw material of the hull hum. */
export function createRoomToneBuffer(ctx: BaseAudioContext, seconds: number = 7): AudioBuffer {
  const rnd = seededRandom(0x5ea5);
  const length = Math.floor(ctx.sampleRate * seconds);
  const fade = Math.floor(length * 0.1);
  const brown = new Float32Array(length + fade);
  let acc = 0;
  for (let i = 0; i < brown.length; i += 1) {
    acc = acc * 0.996 + (rnd() * 2 - 1) * 0.06;
    brown[i] = acc;
  }
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i += 1) {
    // The head is cross-faded in from the overrun, so the last sample flows straight into the first
    const w = Math.min(1, i / fade);
    data[i] = w < 1 ? brown[i]! * Math.sqrt(w) + brown[length + i]! * Math.sqrt(1 - w) : brown[i]!;
  }
  return buffer;
}

/** Dark, smooth, exponentially decaying stereo tail. */
export function createReverbImpulse(ctx: BaseAudioContext, seconds: number, darkness: number): AudioBuffer {
  const rnd = seededRandom(0xbeac0);
  const length = Math.floor(ctx.sampleRate * seconds);
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch += 1) {
    const data = buffer.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < length; i += 1) {
      lp += (1 - darkness) * (rnd() * 2 - 1 - lp);
      data[i] = lp * Math.pow(1 - i / length, 2.6);
    }
  }
  return buffer;
}
