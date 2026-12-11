/**
 * IRON VECTOR (`krunked-ftl`) — Strict lightweight WebAudio double for Vitest (never imported by shipped code).
 *
 * Deliberately throws in the same places a real browser does (non-finite automation, exponential ramps to
 * zero, negative start times, double `start()`), so headless tests catch recipes that would error in Chrome.
 */

interface AutomationEvent {
  readonly kind: 'set' | 'linear' | 'exp' | 'target';
  readonly value: number;
  readonly time: number;
}

function assertFinite(v: number, label: string): void {
  if (!Number.isFinite(v)) throw new TypeError(`${label}: non-finite value ${v}`);
}

export class MockAudioParam {
  public readonly automation: AutomationEvent[] = [];

  public constructor(private current: number = 0) {}

  public get value(): number {
    return this.current;
  }

  public set value(v: number) {
    assertFinite(v, 'AudioParam.value');
    this.current = v;
  }

  /** Last value any automation or direct assignment is heading toward. */
  public get target(): number {
    return this.automation.at(-1)?.value ?? this.current;
  }

  public setValueAtTime(value: number, time: number): this {
    return this.push('set', value, time);
  }

  public linearRampToValueAtTime(value: number, time: number): this {
    return this.push('linear', value, time);
  }

  public exponentialRampToValueAtTime(value: number, time: number): this {
    if (value === 0) throw new RangeError('exponentialRampToValueAtTime target must be non-zero');
    return this.push('exp', value, time);
  }

  public setTargetAtTime(value: number, time: number, constant: number): this {
    assertFinite(constant, 'timeConstant');
    if (constant < 0) throw new RangeError('timeConstant must be non-negative');
    return this.push('target', value, time);
  }

  public cancelScheduledValues(time: number): this {
    assertFinite(time, 'cancelScheduledValues');
    for (let i = this.automation.length - 1; i >= 0; i -= 1) {
      if (this.automation[i]!.time >= time) this.automation.splice(i, 1);
    }
    return this;
  }

  private push(kind: AutomationEvent['kind'], value: number, time: number): this {
    assertFinite(value, `AudioParam.${kind}`);
    assertFinite(time, `AudioParam.${kind} time`);
    if (time < 0) throw new RangeError('automation time must be non-negative');
    this.automation.push({ kind, value, time });
    return this;
  }
}

export class MockAudioNode {
  public readonly outputs: (MockAudioNode | MockAudioParam)[] = [];

  public constructor(
    public readonly context: MockAudioContext,
    public readonly nodeKind: string,
  ) {
    context.nodes.push(this);
  }

  public connect<T extends MockAudioNode | MockAudioParam>(dest: T): T {
    if (!(dest instanceof MockAudioNode) && !(dest instanceof MockAudioParam)) {
      throw new TypeError('connect() destination is not an AudioNode or AudioParam');
    }
    this.outputs.push(dest);
    return dest;
  }

  public disconnect(): void {
    this.outputs.length = 0;
  }
}

export class MockSourceNode extends MockAudioNode {
  public readonly frequency = new MockAudioParam(440);
  public readonly detune = new MockAudioParam(0);
  public readonly playbackRate = new MockAudioParam(1);
  public type = 'sine';
  public buffer: unknown = null;
  public loop = false;
  public onended: (() => void) | null = null;
  public startedAt: number | null = null;
  public stoppedAt: number | null = null;

  public start(time: number = 0): void {
    assertFinite(time, 'start');
    if (time < 0) throw new RangeError('start time must be non-negative');
    if (this.startedAt !== null) throw new Error('InvalidStateError: start() called twice');
    this.startedAt = time;
  }

  public stop(time: number = 0): void {
    assertFinite(time, 'stop');
    if (this.startedAt === null) throw new Error('InvalidStateError: stop() before start()');
    this.stoppedAt = time;
  }

  public setPeriodicWave(): void {
    this.type = 'custom';
  }
}

export class MockGainNode extends MockAudioNode {
  public readonly gain = new MockAudioParam(1);
}

export class MockEffectNode extends MockAudioNode {
  public readonly frequency = new MockAudioParam(350);
  public readonly detune = new MockAudioParam(0);
  public readonly Q = new MockAudioParam(1);
  public readonly gain = new MockAudioParam(0);
  public readonly pan = new MockAudioParam(0);
  public readonly delayTime = new MockAudioParam(0);
  public readonly threshold = new MockAudioParam(-24);
  public readonly knee = new MockAudioParam(30);
  public readonly ratio = new MockAudioParam(12);
  public readonly attack = new MockAudioParam(0.003);
  public readonly release = new MockAudioParam(0.25);
  public type = 'lowpass';
  public buffer: unknown = null;
}

export class MockAudioContext {
  public currentTime = 0;
  public readonly sampleRate = 8000;
  public state: 'suspended' | 'running' | 'closed' = 'suspended';
  public readonly nodes: MockAudioNode[] = [];
  public resumeCalls = 0;
  public suspendCalls = 0;
  public rejectResume = false;
  public readonly destination: MockAudioNode;

  public constructor() {
    this.destination = new MockAudioNode(this, 'destination');
  }

  public get sources(): readonly MockSourceNode[] {
    return this.nodes.filter((n): n is MockSourceNode => n instanceof MockSourceNode);
  }

  public resume(): Promise<void> {
    this.resumeCalls += 1;
    if (this.rejectResume) return Promise.reject(new Error('NotAllowedError'));
    this.state = 'running';
    return Promise.resolve();
  }

  public suspend(): Promise<void> {
    this.suspendCalls += 1;
    this.state = 'suspended';
    return Promise.resolve();
  }

  public createGain(): MockGainNode {
    return new MockGainNode(this, 'gain');
  }

  public createOscillator(): MockSourceNode {
    return new MockSourceNode(this, 'oscillator');
  }

  public createBufferSource(): MockSourceNode {
    return new MockSourceNode(this, 'bufferSource');
  }

  public createBiquadFilter(): MockAudioNode {
    return new MockEffectNode(this, 'biquad');
  }

  public createDynamicsCompressor(): MockAudioNode {
    return new MockEffectNode(this, 'compressor');
  }

  public createStereoPanner(): MockAudioNode {
    return new MockEffectNode(this, 'panner');
  }

  public createDelay(): MockAudioNode {
    return new MockEffectNode(this, 'delay');
  }

  public createConvolver(): MockAudioNode {
    return new MockEffectNode(this, 'convolver');
  }

  public createPeriodicWave(): object {
    return {};
  }

  public createBuffer(channels: number, length: number, sampleRate: number): unknown {
    const data = Array.from({ length: channels }, () => new Float32Array(length));
    return { numberOfChannels: channels, length, sampleRate, getChannelData: (c: number) => data[c]! };
  }
}

export function asAudioContext(mock: MockAudioContext): AudioContext {
  return mock as unknown as AudioContext;
}
