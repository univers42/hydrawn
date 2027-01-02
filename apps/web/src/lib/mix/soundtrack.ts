/**
 * The film's sound, mixed: its voices, the sounds and the music laid over it
 * (`lay.ts`), for the preview and for the export alike.
 *
 * Asked for **any stretch of it, at any time** ({@link Soundtrack.stretch}): nothing is
 * carried from one stretch to the next, so a film started in the middle sounds as it does
 * when it is reached, and the pieces the export asks for are the ones the preview played.
 *
 * - **The music makes room for a voice**: it goes down just before somebody speaks and comes
 *   back once they have stopped. Without it every clip's volume would be set twice.
 * - **Nothing is cut dead**: a clip comes in and goes out over a few milliseconds at least,
 *   or its cut would be heard as a click.
 * - **The whole is held under full**, softly: two loud things at once bend instead of
 *   breaking.
 *
 * Decoded sound is large, and a film is as long as she likes: what has been decoded is let
 * go again after a few others ({@link Kept}).
 *
 * Pure but for the decoder, which is handed in.
 */

import { musicLoop, isMusicKind } from "./beds.ts";
import type { LaidClip, LaidFilm, VoiceSpan } from "./lay.ts";
import { FILE_KIND, hasStart } from "./mix.ts";
import { RATE, isSoundKind, makeSoundOf, soundFacts } from "./synth.ts";

export interface SoundSources {
  /** Scene `frameId`'s voice at {@link RATE}, a channel each; `null` for one not to be read. */
  voice: (frameId: string) => Promise<Float32Array[] | null>;
  /** The sound file brought in on scene `frameId`, the same way. */
  file: (frameId: string) => Promise<Float32Array[] | null>;
}

/** What the music is brought down to under a voice, and how long before and after. */
const UNDER_VOICE = 0.38;
const DOWN_MS = 220;
const UP_MS = 600;
/** The shortest a clip's ends are. */
const EDGE_MS = 6;
/** Where the whole begins to be held back. */
const KNEE = 0.82;

/** A few of the last things made, and no more of them. */
class Kept<Thing> {
  private readonly all = new Map<string, Promise<Thing>>();
  constructor(private readonly least: number) {
    this.most = least;
  }
  private most: number;

  /** Keeps as many as are heard at once: one fewer, and each is made again every time. */
  atOnce(count: number): void {
    this.most = Math.max(this.least, count);
  }

  get(key: string, make: () => Promise<Thing> | Thing): Promise<Thing> {
    const had = this.all.get(key);
    if (had) {
      this.all.delete(key);
      this.all.set(key, had);
      return had;
    }
    const made = Promise.resolve(make());
    this.all.set(key, made);
    for (const old of this.all.keys()) {
      if (this.all.size <= this.most) break;
      this.all.delete(old);
    }
    return made;
  }
}

/** Held softly under full scale: the same up to the knee, and never past 1 after it. */
export function held(sample: number): number {
  const loud = Math.abs(sample);
  if (loud <= KNEE) return sample;
  const over = (loud - KNEE) / (1 - KNEE);
  return Math.sign(sample) * (KNEE + (1 - KNEE) * Math.tanh(over));
}

/** How loud the music is at `ms`, for the voices: 1 where nobody is near to speaking. */
export function roomFor(speech: LaidFilm["speech"], ms: number): number {
  let down = 0;
  for (const { fromMs, toMs } of speech) {
    if (fromMs - DOWN_MS > ms) break;
    if (ms >= toMs + UP_MS) continue;
    const share =
      ms < fromMs ? 1 - (fromMs - ms) / DOWN_MS : ms > toMs ? 1 - (ms - toMs) / UP_MS : 1;
    down = Math.max(down, share);
  }
  return 1 - (1 - UNDER_VOICE) * down;
}

/** How loud a clip is `ms` of the film, its volume and its two ends. */
export function loudnessAt(clip: LaidClip, ms: number): number {
  const into = ms - clip.fromMs;
  const left = clip.toMs - ms;
  if (into < 0 || left <= 0) return 0;
  const comes = Math.min(1, into / Math.max(EDGE_MS, clip.fadeIn));
  const goes = Math.min(1, left / Math.max(EDGE_MS, clip.fadeOut));
  // By the square, which is heard as even where a straight line is heard to drop late.
  return (clip.amount / 100) * comes ** 2 * goes ** 2;
}

/** The gain changes this often, in samples: a hundredth of a second, in a straight line. */
const STEP = RATE / 100;

/** `source` added to `out` from sample `at` of it on, as loud as `gain` says over the film. */
function add(
  out: readonly Float32Array[],
  source: readonly Float32Array[],
  place: {
    /** Sample of the film `out` begins at, and the one the source's first is laid at. */
    from: number;
    laid: number;
    /** Where in the source that first is, and whether it goes round. */
    skip: number;
    round: boolean;
    /** The samples of the film it is heard between. */
    begins: number;
    ends: number;
  },
  gain: (ms: number) => number,
): void {
  const [first] = source;
  if (!first || first.length === 0) return;
  const start = Math.max(0, place.begins - place.from);
  const stop = Math.min(out[0]!.length, place.ends - place.from);
  const lead = place.from - place.laid + place.skip;
  const last = place.round ? stop : Math.min(stop, first.length - lead);
  const loudAt = (sample: number): number => gain(((place.from + sample) * 1000) / RATE);
  for (let block = Math.floor(start / STEP) * STEP; block < last; block += STEP) {
    const before = loudAt(block);
    const after = loudAt(block + STEP);
    if (before === 0 && after === 0) continue;
    const slope = (after - before) / STEP;
    const to = Math.min(last, block + STEP);
    out.forEach((channel, at) => {
      const samples = source[at] ?? first;
      for (let i = Math.max(start, block); i < to; i++) {
        const read = place.round ? (i + lead) % first.length : i + lead;
        if (read >= 0) channel[i]! += samples[read]! * (before + slope * (i - block));
      }
    });
  }
}

const sampleAt = (ms: number): number => Math.round((ms * RATE) / 1000);

export class Soundtrack {
  private readonly decoded = new Kept<Float32Array[] | null>(4);
  private readonly made = new Kept<Float32Array[]>(24);

  constructor(
    private readonly film: LaidFilm,
    private readonly sources: SoundSources,
  ) {}

  /** The whole of it, in samples. */
  get samples(): number {
    return sampleAt(this.film.lengthMs);
  }

  private voice({ frameId }: VoiceSpan): Promise<Float32Array[] | null> {
    return this.decoded.get(`voice ${frameId}`, () => this.sources.voice(frameId));
  }

  private source(clip: LaidClip): Promise<Float32Array[] | null> | null {
    const { kind, frameId } = clip;
    if (kind === FILE_KIND)
      return this.decoded.get(`file ${frameId}`, () => this.sources.file(frameId));
    if (isMusicKind(kind)) return this.made.get(kind, () => musicLoop(kind));
    if (!isSoundKind(kind)) return null;
    const ms = soundFacts(kind).bed ? clip.len : 0;
    return this.made.get(`${kind} ${ms}`, () => [makeSoundOf(kind, ms)]);
  }

  /** The scenes with a voice or a sound file that cannot be read, by their place in the film. */
  async unheard(cancelled: () => boolean = () => false): Promise<number[]> {
    const lost = new Set<number>();
    for (const voice of this.film.voices) {
      if (cancelled()) break;
      if (!(await this.voice(voice))) lost.add(voice.index);
    }
    for (const clip of this.film.clips) {
      if (cancelled()) break;
      if (clip.kind === FILE_KIND && !(await this.source(clip))) lost.add(clip.index);
    }
    return [...lost].sort((a, b) => a - b);
  }

  /** `length` samples from sample `from` of the film on, in two channels. */
  async stretch(from: number, length: number): Promise<Float32Array[]> {
    const out = [new Float32Array(length), new Float32Array(length)];
    const [fromMs, toMs] = [(from * 1000) / RATE, ((from + length) * 1000) / RATE];
    const heard = (from: number, to: number): boolean => from < toMs && to > fromMs;
    this.decoded.atOnce(
      this.film.voices.filter((voice) => heard(voice.atMs, voice.endMs)).length +
        this.film.clips.filter((clip) => clip.kind === FILE_KIND && heard(clip.fromMs, clip.toMs))
          .length,
    );
    for (const clip of this.film.clips) {
      if (clip.lane === "fx" || clip.fromMs >= toMs || clip.toMs <= fromMs) continue;
      const source = await this.source(clip);
      if (!source) continue;
      const laid = sampleAt(clip.fromMs);
      const music = clip.lane === "music";
      add(
        out,
        source,
        {
          from,
          laid,
          skip: hasStart(clip) ? sampleAt(clip.skip) : 0,
          round: isMusicKind(clip.kind),
          begins: laid,
          ends: sampleAt(clip.toMs),
        },
        (ms) => loudnessAt(clip, ms) * (music ? roomFor(this.film.speech, ms) : 1),
      );
    }
    for (const voice of this.film.voices) {
      if (voice.atMs >= toMs || voice.endMs <= fromMs) continue;
      const source = await this.voice(voice);
      if (!source) continue;
      const laid = sampleAt(voice.atMs);
      const edge = (ms: number): number =>
        Math.min(
          1,
          Math.max(0, (voice.endMs - ms) / EDGE_MS),
          Math.max(0, (ms - voice.atMs) / 2 + 0.5),
        );
      add(
        out,
        source,
        {
          from,
          laid,
          skip: sampleAt(voice.fromMs),
          round: false,
          begins: laid,
          ends: sampleAt(voice.endMs),
        },
        (ms) => voice.gain * edge(ms),
      );
    }
    for (const channel of out) {
      for (let i = 0; i < channel.length; i++) channel[i] = held(channel[i]!);
    }
    return out;
  }
}
