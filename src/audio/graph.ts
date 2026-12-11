/**
 * IRON VECTOR (`krunked-ftl`) — WebAudio bus graph.
 *
 *   music stems -> musicInput --------------------+-> musicTone (warm low-pass / pause muffle) -> musicVolume -+
 *               -> musicReverb -> hall ----------->|                                                           |
 *               -> musicEcho -> dotted delay ----->+                                                           +-> master -> peak limiter -> out
 *   sfx voices  -> sfxInput ----------------------+-> sfxVolume ----------------------------------------------+
 *               -> sfxReverb -> short room ------->+
 *
 * Music and SFX volumes sit after their own wet returns, so muting one leaves zero residue in the other.
 */

import { createReverbImpulse } from './buffers';

export const MUSIC_TONE_OPEN_HZ = 9500;
export const MUSIC_TONE_MUFFLED_HZ = 400;

export interface AudioGraph {
  readonly musicInput: GainNode;
  readonly musicReverb: GainNode;
  readonly musicEcho: GainNode;
  readonly musicEchoDelay: DelayNode;
  readonly musicTone: BiquadFilterNode;
  readonly musicVolume: GainNode;
  readonly sfxInput: GainNode;
  readonly sfxReverb: GainNode;
  readonly sfxVolume: GainNode;
}

export function createAudioGraph(ctx: BaseAudioContext): AudioGraph {
  const gain = (value: number): GainNode => {
    const g = ctx.createGain();
    g.gain.value = value;
    return g;
  };
  const lowpass = (hz: number): BiquadFilterNode => {
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = hz;
    f.Q.value = 0.5;
    return f;
  };

  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -10;
  limiter.knee.value = 6;
  limiter.ratio.value = 20;
  limiter.attack.value = 0.002;
  limiter.release.value = 0.18;
  limiter.connect(ctx.destination);
  const master = gain(0.8);
  master.connect(limiter);

  // Music chain
  const musicVolume = gain(1);
  musicVolume.connect(master);
  const musicTone = lowpass(MUSIC_TONE_OPEN_HZ);
  musicTone.connect(musicVolume);
  const musicInput = gain(1);
  musicInput.connect(musicTone);

  const musicReverb = gain(1);
  const hall = ctx.createConvolver();
  hall.buffer = createReverbImpulse(ctx, 2.6, 0.72);
  const hallReturn = gain(0.55);
  musicReverb.connect(hall);
  hall.connect(hallReturn);
  hallReturn.connect(musicTone);

  const musicEcho = gain(1);
  const musicEchoDelay = ctx.createDelay(1.5);
  musicEchoDelay.delayTime.value = 0.45;
  const echoTone = lowpass(2400);
  const feedback = gain(0.34);
  musicEcho.connect(musicEchoDelay);
  musicEchoDelay.connect(echoTone);
  echoTone.connect(feedback);
  feedback.connect(musicEchoDelay);
  echoTone.connect(musicTone);
  echoTone.connect(musicReverb);

  // SFX chain
  const sfxVolume = gain(1);
  sfxVolume.connect(master);
  const sfxInput = gain(1);
  sfxInput.connect(sfxVolume);
  const sfxReverb = gain(0.22);
  const room = ctx.createConvolver();
  room.buffer = createReverbImpulse(ctx, 0.9, 0.6);
  sfxReverb.connect(room);
  room.connect(sfxVolume);

  return { musicInput, musicReverb, musicEcho, musicEchoDelay, musicTone, musicVolume, sfxInput, sfxReverb, sfxVolume };
}
