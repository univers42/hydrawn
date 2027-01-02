/**
 * The film's sound as it is played in the preview: the mixer's stretches (`soundtrack.ts`)
 * laid one after another on the browser's own clock, a little ahead of it.
 *
 * **The sound is the clock.** What is on screen follows where the loudspeaker is, and not
 * the other way round: a picture a frame late is not seen, and a sound that stops to wait
 * for one is heard.
 */

import { RATE } from "./synth.ts";

/** As much of an `AudioContext` as this needs. */
export type Out = Pick<
  AudioContext,
  "currentTime" | "state" | "createBuffer" | "createBufferSource" | "destination" | "resume"
> & { outputLatency?: number };

/** A stretch of sound, in samples. */
const PIECE = RATE / 2;
/** How far ahead of the loudspeaker there is sound ready. */
const AHEAD_S = 1.6;
/** From the word go to the first sample: time enough for it to be laid. */
const LEAD_S = 0.05;

export class Speaker {
  private journey = 0;
  private playing: { fromMs: number; beganAt: number } | null = null;
  private next = 0;
  private busy = false;
  private readonly laid = new Set<AudioBufferSourceNode>();

  constructor(
    private readonly out: Out,
    private readonly stretch: (from: number, length: number) => Promise<Float32Array[]>,
    private readonly samples: () => number,
  ) {}

  /** Starts the sound at `fromMs` of the film, once its first stretch is made. */
  async play(fromMs: number): Promise<void> {
    this.stop();
    const journey = this.journey;
    const from = Math.round((fromMs * RATE) / 1000);
    const first = await this.made(from);
    if (journey !== this.journey) return;
    this.playing = { fromMs, beganAt: this.out.currentTime + LEAD_S };
    this.next = from;
    if (first) this.lay(first);
    this.pump();
  }

  /** Where the sound is, in milliseconds of the film; `null` while none is heard. */
  position(): number | null {
    if (!this.playing || this.out.state !== "running") return null;
    const { fromMs, beganAt } = this.playing;
    const heard = this.out.currentTime - beganAt - (this.out.outputLatency || 0);
    return fromMs + Math.max(0, heard * 1000);
  }

  /** Keeps enough sound ready. To be called often: once a frame is plenty. */
  pump(): void {
    if (!this.playing || this.busy) return;
    const ready = this.timeOf(this.next) - this.out.currentTime;
    if (ready > AHEAD_S || this.next >= this.samples()) return;
    const journey = this.journey;
    this.busy = true;
    void this.made(this.next).then((channels) => {
      // Another stretch may be on its way by now, and busy is that one's.
      if (journey !== this.journey) return;
      this.busy = false;
      if (channels) this.lay(channels);
      this.pump();
    });
  }

  stop(): void {
    this.journey += 1;
    this.playing = null;
    this.busy = false;
    for (const source of this.laid) {
      source.onended = null;
      source.stop();
      source.disconnect();
    }
    this.laid.clear();
  }

  private made(from: number): Promise<Float32Array[] | null> {
    const length = Math.min(PIECE, this.samples() - from);
    return length > 0 ? this.stretch(from, length) : Promise.resolve(null);
  }

  private timeOf(sample: number): number {
    const { fromMs, beganAt } = this.playing!;
    return beganAt + sample / RATE - fromMs / 1000;
  }

  private lay(channels: Float32Array[]): void {
    const length = channels[0]!.length;
    const buffer = this.out.createBuffer(channels.length, length, RATE);
    channels.forEach((samples, at) => buffer.getChannelData(at).set(samples));
    const source = this.out.createBufferSource();
    source.buffer = buffer;
    source.connect(this.out.destination);
    const at = this.timeOf(this.next);
    // Made too late, its start is past: the rest of it is still on time.
    const late = Math.max(0, this.out.currentTime - at);
    if (late < length / RATE) {
      source.start(Math.max(at, this.out.currentTime), late);
      this.laid.add(source);
      source.onended = () => this.laid.delete(source);
    }
    this.next += length;
  }
}
