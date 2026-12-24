/** Just enough of Web Audio to see what gets connected, started and faded. */
class FakeParam {
  value: number;
  /** Changes that glide; everything else happens at once. */
  glides: number[] = [];
  /** What is planned, and where that begins. */
  private plan: { to: number; at: number; within: number }[] = [];
  private from: number;
  constructor(
    value: number,
    private readonly now = () => 0,
  ) {
    this.value = value;
    this.from = value;
  }
  setTargetAtTime(value: number, at = 0, within = 0) {
    this.value = value;
    this.glides.push(value);
    this.plan.push({ to: value, at, within });
  }
  setValueAtTime(value: number, at = 0) {
    this.value = value;
    this.plan.push({ to: value, at, within: 0 });
  }
  cancelScheduledValues() {
    this.from = this.heard();
    this.plan = [];
  }
  /** What it really is by now, however far it still has to go. */
  heard(time = this.now()): number {
    const plan = this.plan
      .filter(({ at }) => at <= time)
      .sort((a, b) => a.at - b.at);
    return plan.reduce((value, { to, at, within }, index) => {
      const until = plan[index + 1]?.at ?? time;
      return within ? to + (value - to) * Math.exp((at - until) / within) : to;
    }, this.from);
  }
}

export class FakeNode {
  readonly targets = new Set<FakeNode>();
  channelCount = 2;
  channelCountMode = "max";
  constructor(readonly kind: string) {}
  connect(target: FakeNode) {
    this.targets.add(target);
    return target;
  }
  disconnect(target?: FakeNode) {
    if (target) this.targets.delete(target);
    else this.targets.clear();
  }
  /** Whether sound that enters here is heard over there. */
  reaches(target: FakeNode): boolean {
    return (
      this === target || [...this.targets].some((next) => next.reaches(target))
    );
  }
}
class FakeGain extends FakeNode {
  readonly gain: FakeParam;
  constructor(now: () => number) {
    super("gain");
    this.gain = new FakeParam(1, now);
  }
}
export class FakeTrack extends FakeNode {
  buffer: unknown;
  readonly playbackRate = { value: 1 };
  loop = false;
  loopStart = 0;
  loopEnd = 0;
  onended?: () => void;
  /** Where in the track it began, and when it was told to stop. */
  startedAt?: number;
  stoppedAt?: number;
  /** When it was told to begin. */
  begins = 0;
  start(when = 0, offset = 0) {
    this.begins = when;
    this.startedAt = offset;
  }
  stop(when: number) {
    this.stoppedAt = when;
  }
  get plays() {
    return this.startedAt !== undefined && this.stoppedAt === undefined;
  }
}

/** Work in the audio thread, with everything that was sent there. */
export class FakeWorkletNode extends FakeNode {
  static created: FakeWorkletNode[] = [];
  readonly messages: unknown[] = [];
  readonly port = {
    postMessage: (message: unknown) => void this.messages.push(message),
  };
  constructor(
    _context: unknown,
    name: string,
    readonly options: { processorOptions: unknown },
  ) {
    super(name);
    FakeWorkletNode.created.push(this);
  }
}

export class FakeAudioContext {
  static created: FakeAudioContext[] = [];
  /** Set to make a browser that cannot work in the audio thread. */
  static modules: () => Promise<void> = async () => {};
  readonly audioWorklet = { addModule: () => FakeAudioContext.modules() };
  currentTime = 0;
  state: "suspended" | "running" | "closed" = "suspended";
  readonly destination = new FakeNode("destination");
  readonly gains: FakeGain[] = [];
  readonly tracks: FakeTrack[] = [];
  readonly elements = new Map<object, FakeNode>();
  /** Set to keep the browser from allowing sound. */
  static allowed = true;
  constructor() {
    FakeAudioContext.created.push(this);
  }
  createGain() {
    const node = new FakeGain(() => this.currentTime);
    this.gains.push(node);
    return node;
  }
  createDynamicsCompressor() {
    return Object.assign(new FakeNode("limiter"), {
      threshold: new FakeParam(-24),
      knee: new FakeParam(30),
      ratio: new FakeParam(12),
      attack: new FakeParam(0.003),
      release: new FakeParam(0.25),
    });
  }
  createBufferSource() {
    const node = new FakeTrack("track");
    this.tracks.push(node);
    return node;
  }
  createBuffer(channels: number, length: number, sampleRate: number) {
    const planes = Array.from(
      { length: channels },
      () => new Float32Array(length),
    );
    return {
      sampleRate,
      length,
      getChannelData: (side: number) => planes[side],
    };
  }
  createMediaElementSource(element: object) {
    if (this.elements.has(element))
      throw new DOMException("Already connected", "InvalidStateError");
    const node = new FakeNode("element");
    this.elements.set(element, node);
    return node;
  }
  async resume() {
    if (!FakeAudioContext.allowed) throw new DOMException("Not allowed");
    this.state = "running";
  }
  async close() {
    this.state = "closed";
  }
}
