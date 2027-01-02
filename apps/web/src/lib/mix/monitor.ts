/**
 * The film's preview, as states and a clock: play, pause, a moment gone to, and the end
 * (`FilmMonitor.svelte` shows it, `filmShow.ts` paints it, `speaker.ts` is heard).
 *
 * The clock is the sound's while sound is heard, and the page's otherwise: a browser that
 * has not let the page speak yet still shows the film at its own pace.
 *
 * **No moment is shown before it can be shown whole**, as when a scene is played
 * (`scenePlayer.ts`): a picture not decoded yet stops the clock, and the sound with it.
 *
 * Injected, so that every state is a unit test.
 */

export interface MonitorState {
  /** `waiting` is playing, held for a picture or for the first of the sound. */
  status: "paused" | "waiting" | "playing" | "ended";
  ms: number;
}

export interface MonitorDeps {
  now: () => number;
  raf: (run: () => void) => number;
  caf: (handle: number) => void;
  lengthMs: () => number;
  /** Whether the moment can be shown whole: a poll, which gets its pictures under way. */
  ready: (ms: number) => boolean;
  show: (ms: number) => void;
  sound: {
    play(fromMs: number): Promise<void>;
    position(): number | null;
    pump(): void;
    stop(): void;
  };
  onChange: (state: MonitorState) => void;
}

export class Monitor {
  private state: MonitorState = { status: "paused", ms: 0 };
  private frame: number | null = null;
  /** Goes up with every change of mind, so that an answer that comes late is dropped. */
  private journey = 0;
  /** The page's clock, for while the sound has none: when it was at which moment. */
  private since = { now: 0, ms: 0 };

  constructor(private readonly deps: MonitorDeps) {}

  get current(): MonitorState {
    return this.state;
  }

  private set(status: MonitorState["status"], ms = this.state.ms): void {
    if (status === this.state.status && ms === this.state.ms) return;
    this.state = { status, ms };
    this.deps.onChange(this.state);
  }

  private next(run: () => void): void {
    this.cancel();
    this.frame = this.deps.raf(() => {
      this.frame = null;
      run();
    });
  }

  private cancel(): void {
    if (this.frame !== null) this.deps.caf(this.frame);
    this.frame = null;
  }

  private halt(): void {
    this.journey += 1;
    this.cancel();
    this.deps.sound.stop();
  }

  /** Plays from where it is; from the start once it is over. */
  play(): void {
    if (this.state.status === "playing" || this.state.status === "waiting") return;
    const over = this.state.status === "ended" || this.state.ms >= this.deps.lengthMs() - 1;
    this.halt();
    this.set("waiting", over ? 0 : this.state.ms);
    this.begin();
  }

  private begin(): void {
    if (!this.deps.ready(this.state.ms)) {
      this.next(() => this.begin());
      return;
    }
    this.deps.show(this.state.ms);
    const journey = this.journey;
    const { ms } = this.state;
    void this.deps.sound
      .play(ms)
      // No sound is no reason for no film.
      .catch(() => undefined)
      .then(() => {
        if (journey !== this.journey) return;
        this.since = { now: this.deps.now(), ms };
        this.set("playing");
        this.next(() => this.step());
      });
  }

  private step(): void {
    const { deps } = this;
    const heard = deps.sound.position();
    const counted = this.since.ms + deps.now() - this.since.now;
    // Never back, whichever clock it is read from.
    const ms = Math.max(this.state.ms, heard ?? counted);
    if (heard !== null) this.since = { now: deps.now(), ms };
    const end = deps.lengthMs();
    const last = Math.max(0, end - 1);
    if (ms >= end && !deps.ready(last)) {
      this.halt();
      this.set("waiting", last);
      this.begin();
      return;
    }
    if (ms >= end) {
      this.halt();
      deps.show(last);
      this.set("ended", end);
      return;
    }
    if (!deps.ready(ms)) {
      this.halt();
      this.set("waiting", ms);
      this.begin();
      return;
    }
    deps.show(ms);
    deps.sound.pump();
    this.set("playing", ms);
    this.next(() => this.step());
  }

  pause(): void {
    if (this.state.status !== "playing" && this.state.status !== "waiting") return;
    this.halt();
    this.set("paused");
  }

  toggle(): void {
    if (this.state.status === "playing" || this.state.status === "waiting") this.pause();
    else this.play();
  }

  /** Goes to `ms`, and stays what it was: playing it plays on from there. */
  seek(ms: number): void {
    const to = Math.min(Math.max(0, ms), Math.max(0, this.deps.lengthMs() - 1));
    const on = this.state.status === "playing" || this.state.status === "waiting";
    this.halt();
    this.set(on ? "waiting" : "paused", to);
    if (on) this.begin();
    else this.still();
  }

  /** The moment it is at, shown as soon as it can be: after a change of the film, too. */
  still(): void {
    if (this.deps.ready(this.state.ms)) this.deps.show(this.state.ms);
    else this.next(() => this.still());
  }

  /**
   * Lets the film be **changed while it is shown**: it stops for `write`, and goes on from
   * the same moment of what the film has become.
   */
  aside(write: () => void): void {
    const on = this.state.status === "playing" || this.state.status === "waiting";
    this.halt();
    try {
      write();
    } finally {
      const ms = Math.min(this.state.ms, Math.max(0, this.deps.lengthMs() - 1));
      this.set(on ? "waiting" : "paused", ms);
      if (on) this.begin();
      else this.still();
    }
  }

  stop(): void {
    this.halt();
    this.set("paused");
  }
}
