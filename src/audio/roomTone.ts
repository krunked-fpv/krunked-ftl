/**
 * IRON VECTOR (`krunked-ftl`) — Starship room tone: a continuous, barely-there hull & reactor hum.
 *
 * Lives on the SFX bus (the sound of the ship, not of the score), so the 10% music mix never buries it and
 * muting SFX silences it.
 */

import { createRoomToneBuffer } from './buffers';
import type { AudioGraph } from './graph';
import type { MusicScene } from './musicEngine';

/** The hum recedes in battle so the tactical pulse owns the low end. */
const LEVELS: Readonly<Record<MusicScene, number>> = { explore: 0.09, battle: 0.045 };
const SETTLE_TIME_CONSTANT_SEC = 0.9;

export class RoomTone {
  private readonly out: GainNode;
  private level = 0;

  public constructor(
    private readonly ctx: BaseAudioContext,
    graph: AudioGraph,
  ) {
    const src = ctx.createBufferSource();
    src.buffer = createRoomToneBuffer(ctx);
    src.loop = true;

    // Two wide resonances, hull plating and reactor, summed and kept under ~180 Hz
    const lid = ctx.createBiquadFilter();
    lid.type = 'lowpass';
    lid.frequency.value = 180;
    lid.Q.value = 0.5;
    for (const [hz, amount] of [
      [88, 1],
      [142, 0.8],
    ] as const) {
      const band = ctx.createBiquadFilter();
      band.type = 'bandpass';
      band.frequency.value = hz;
      band.Q.value = 0.9;
      const mix = ctx.createGain();
      mix.gain.value = amount;
      src.connect(band);
      band.connect(mix);
      mix.connect(lid);
    }

    // Breathes once every ~12 seconds
    const breath = ctx.createGain();
    breath.gain.value = 0.85;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.08;
    const depth = ctx.createGain();
    depth.gain.value = 0.15;
    lfo.connect(depth);
    depth.connect(breath.gain);

    this.out = ctx.createGain();
    this.out.gain.value = 0;
    lid.connect(breath);
    breath.connect(this.out);
    this.out.connect(graph.sfxInput);
    src.start(ctx.currentTime);
    lfo.start(ctx.currentTime);
  }

  public setScene(scene: MusicScene): void {
    const level = LEVELS[scene];
    if (level === this.level) return;
    this.level = level;
    this.out.gain.setTargetAtTime(level, this.ctx.currentTime, SETTLE_TIME_CONSTANT_SEC);
  }

  public getLevel(): number {
    return this.level;
  }
}
