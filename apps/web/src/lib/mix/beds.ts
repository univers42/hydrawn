/**
 * The music that comes with the timeline: played by arithmetic, as the sounds are
 * (`synth.ts`), and for the same reasons — nothing to fetch, nobody's licence, nothing in
 * the save but a name. Each is a loop of eight bars, tiled for as long as its clip lasts.
 *
 * Written to lie under a voice: chords and a beat, and no melody to listen to.
 *
 * Pure.
 */

import { PEAK, RATE, levelled, noiseFrom } from "./synth.ts";

const TAU = Math.PI * 2;
const BARS = 8;
const BEATS = 4;

interface Song {
  /** Beats a minute. */
  pace: number;
  /** A chord a bar, as half steps from middle C. */
  chords: readonly (readonly number[])[];
  /** Which notes of the chord are plucked, an eighth each; `null` is a rest. */
  pluck: readonly (number | null)[];
  /** How long a plucked note rings, 0 to 1. */
  ring: number;
  octave: number;
  pad: number;
  bass: number;
  /** Eighths a drum falls on. */
  kick: readonly number[];
  shaker: number;
  clap: readonly number[];
}

const C = [0, 4, 7, 12];
const G = [-5, -1, 2, 7];
const AM = [-3, 0, 4, 9];
const F = [-7, -3, 0, 5];
const EM = [-8, -5, -1, 4];
const DM = [-10, -7, -3, 2];

const SONGS = {
  /** A ukulele in the sun: for a story told to somebody. */
  sunny: {
    pace: 108,
    chords: [C, G, AM, F, C, G, F, G],
    pluck: [0, 2, 3, 2, 1, 3, 2, 3],
    ring: 0.55,
    octave: 1,
    pad: 0.1,
    bass: 0.5,
    kick: [0, 4],
    shaker: 0.22,
    clap: [2, 6],
  },
  /** A slow pad with a note now and then: for what has to be understood. */
  calm: {
    pace: 76,
    chords: [C, AM, F, G, C, EM, F, G],
    pluck: [0, null, 2, null, 3, null, 1, null],
    ring: 0.85,
    octave: 1,
    pad: 0.5,
    bass: 0.35,
    kick: [],
    shaker: 0,
    clap: [],
  },
  /** Something being got on with. */
  drive: {
    pace: 120,
    chords: [AM, F, C, G, AM, F, DM, G],
    pluck: [0, 3, 2, 3, 1, 3, 2, 3],
    ring: 0.3,
    octave: 1,
    pad: 0.16,
    bass: 0.75,
    kick: [0, 2, 4, 6],
    shaker: 0.3,
    clap: [2, 6],
  },
} as const satisfies Record<string, Song>;

export type MusicKind = keyof typeof SONGS;
export const MUSIC_KINDS = Object.keys(SONGS) as MusicKind[];
export const isMusicKind = (kind: string): kind is MusicKind => Object.hasOwn(SONGS, kind);

/** What a piece of music is laid at, in percent: under a voice, and not beside it. */
export const MUSIC_AMOUNT = 55;

const pitch = (halfSteps: number): number => 261.63 * 2 ** (halfSteps / 12);

/** A plucked string: noise in a loop as long as its note, dulled a little each time round. */
function string(hz: number, seconds: number, ring: number, seed: number): Float32Array {
  const noise = noiseFrom(seed);
  const loop = new Float32Array(Math.max(2, Math.round(RATE / hz)));
  let soft = 0;
  for (let i = 0; i < loop.length; i++) loop[i] = soft = soft * 0.55 + noise() * 0.45;
  const out = new Float32Array(Math.round(seconds * RATE));
  // So that a high string and a low one die away in the same time.
  const kept = Math.exp(-loop.length / RATE / (0.12 + ring * 0.9));
  for (let i = 0, at = 0; i < out.length; i++) {
    const next = (at + 1) % loop.length;
    // Under a thousandth of a second to come in: a finger, and not a click.
    out[i] = loop[at]! * Math.min(1, i / 40);
    loop[at] = (loop[at]! * 0.5 + loop[next]! * 0.5) * kept;
    at = next;
  }
  return out;
}

/** One time round, two channels: its last notes ring on into its first. */
function loopOf(song: Song): [Float32Array, Float32Array] {
  const eighth = 60 / song.pace / 2;
  const bar = eighth * BEATS * 2;
  const length = Math.round(BARS * bar * RATE);
  const left = new Float32Array(length);
  const right = new Float32Array(length);
  const lay = (samples: Float32Array, seconds: number, loud: number, pan: number): void => {
    const from = Math.round(seconds * RATE);
    const [l, r] = [Math.cos(((pan + 1) * Math.PI) / 4), Math.sin(((pan + 1) * Math.PI) / 4)];
    for (let i = 0; i < samples.length; i++) {
      const at = (from + i) % length;
      left[at]! += samples[i]! * loud * l;
      right[at]! += samples[i]! * loud * r;
    }
  };
  const made = (seconds: number, at: (t: number, i: number) => number): Float32Array =>
    Float32Array.from({ length: Math.round(seconds * RATE) }, (_, i) => at(i / RATE, i));

  const kick = made(0.22, (t) => {
    const phase = 46 * t + (74 * (1 - Math.exp(-30 * t))) / 30;
    return Math.sin(TAU * phase) * Math.exp(-t / 0.07);
  });
  const shaken = noiseFrom(5);
  let before = 0;
  const shaker = made(0.06, (t) => {
    const air = shaken();
    const thin = air - before;
    before = air;
    return thin * Math.exp(-t / 0.014);
  });
  const struck = noiseFrom(9);
  let dull = 0;
  const clap = made(0.13, (t) => {
    dull = dull * 0.6 + struck() * 0.4;
    return dull * Math.exp(-t / 0.03);
  });

  song.chords.forEach((chord, index) => {
    const begins = index * bar;
    song.pluck.forEach((which, step) => {
      if (which === null) return;
      const hz = pitch(chord[which]! + 12 * song.octave);
      // Never quite on the beat, nor twice as loud: somebody is playing.
      const late = ((index * 7 + step * 3) % 5) * 0.0016;
      const loud = 0.34 * (step % 4 === 0 ? 1 : 0.72 + ((index + step) % 3) * 0.06);
      const pan = ((step % 4) - 1.5) * 0.28;
      lay(
        string(hz, 0.5 + song.ring * 1.6, song.ring, 97 + index * 8 + step),
        begins + step * eighth + late,
        loud,
        pan,
      );
    });
    for (const [beat, loud] of [
      [0, 1],
      [4, 0.8],
    ] as const) {
      const hz = pitch(chord[0]! - 24);
      const note = made(eighth * 3.4, (t) => {
        const body = Math.sin(TAU * hz * t) + 0.28 * Math.sin(TAU * hz * 2 * t);
        return body * Math.min(1, t / 0.012) * Math.exp(-t / 0.5);
      });
      lay(note, begins + beat * eighth, 0.3 * song.bass * loud, 0);
    }
    if (song.pad > 0) {
      chord.slice(0, 3).forEach((half, at) => {
        const hz = pitch(half);
        const note = made(bar * 1.15, (t) => {
          const up = Math.min(1, t / 0.5, (bar * 1.15 - t) / 0.5);
          return (
            (Math.sin(TAU * hz * t) + 0.6 * Math.sin(TAU * hz * 1.003 * t + 1)) *
            up *
            (0.9 + 0.1 * Math.sin(TAU * 0.4 * t))
          );
        });
        lay(note, begins, 0.1 * song.pad, (at - 1) * 0.5);
      });
    }
    for (const step of song.kick) lay(kick, begins + step * eighth, 0.34, 0);
    for (const step of song.clap) lay(clap, begins + step * eighth, 0.26, 0.15);
    if (song.shaker > 0) {
      for (let step = 0; step < 8; step++) {
        lay(shaker, begins + step * eighth, song.shaker * (step % 2 ? 0.34 : 0.2), -0.3);
      }
    }
  });

  // The two together, so that what is in the middle stays there.
  const both = new Float32Array(length * 2);
  both.set(left);
  both.set(right, length);
  levelled(both, PEAK);
  return [both.subarray(0, length), both.subarray(length)];
}

const made = new Map<MusicKind, [Float32Array, Float32Array]>();

/** One time round of a piece of music: to be tiled from its first sample. Made once. */
export function musicLoop(kind: MusicKind): [Float32Array, Float32Array] {
  let loop = made.get(kind);
  if (!loop) {
    loop = loopOf(SONGS[kind]);
    made.set(kind, loop);
  }
  return loop;
}
