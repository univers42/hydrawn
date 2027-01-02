import { describe, expect, it } from "vitest";
import { MUSIC_KINDS, musicLoop } from "./beds.ts";
import type { LaidClip, LaidFilm, VoiceSpan } from "./lay.ts";
import { NO_CAPTIONS } from "./mix.ts";
import { Soundtrack, held, loudnessAt, roomFor } from "./soundtrack.ts";
import { PEAK, RATE, SOUND_KINDS, makeSoundOf, soundFacts } from "./synth.ts";

const clip = (patch: Partial<LaidClip>): LaidClip => ({
  id: "c1",
  frameId: "one",
  index: 0,
  lane: "sfx",
  kind: "file",
  at: 0,
  len: 1000,
  amount: 100,
  fadeIn: 0,
  fadeOut: 0,
  skip: 0,
  fromMs: 0,
  toMs: 1000,
  ...patch,
});
const voice = (patch: Partial<VoiceSpan>): VoiceSpan => ({
  frameId: "one",
  index: 0,
  atMs: 0,
  endMs: 1000,
  fromMs: 0,
  toMs: 1000,
  gain: 1,
  ...patch,
});
const film = (patch: Partial<LaidFilm>): LaidFilm => ({
  lengthMs: 4000,
  clips: [],
  voices: [],
  speech: [],
  captions: NO_CAPTIONS,
  lines: [],
  ...patch,
});
/** A sound whose every sample says which one it is, in ten-thousandths of a second. */
const counting = (ms: number): Float32Array[] => [
  Float32Array.from({ length: (ms * RATE) / 1000 }, (_, at) => at / (ms * RATE)),
];
const steady = (ms: number, value: number): Float32Array[] => [
  new Float32Array((ms * RATE) / 1000).fill(value),
];
const sources = (given: { voice?: Float32Array[] | null; file?: Float32Array[] | null }) => ({
  voice: () => Promise.resolve(given.voice ?? null),
  file: () => Promise.resolve(given.file ?? null),
});
const at = (ms: number): number => Math.round((ms * RATE) / 1000);

describe("the sounds that come with it", () => {
  it.each(SOUND_KINDS)("%s is there, is no louder than the rest, and is the same twice", (kind) => {
    const made = makeSoundOf(kind, 700);
    const most = made.reduce((peak, sample) => Math.max(peak, Math.abs(sample)), 0);
    expect(most).toBeCloseTo(PEAK, 5);
    expect(made.length).toBe(at(soundFacts(kind).bed ? 700 : soundFacts(kind).ms));
    expect(makeSoundOf(kind, 700)).toEqual(made);
    // No click at either end.
    expect(Math.abs(made[0]!)).toBeLessThan(0.02);
    expect(Math.abs(made.at(-1)!)).toBeLessThan(0.02);
  });

  it.each(MUSIC_KINDS)("%s goes round without a jump", (kind) => {
    for (const side of musicLoop(kind)) {
      const jump = Math.abs(side[0]! - side.at(-1)!);
      expect(jump).toBeLessThan(0.06);
      expect(side.every(Number.isFinite)).toBe(true);
    }
  });
});

describe("a stretch of the film's sound", () => {
  it("has a voice at its scene's first sample, from where its take is trimmed", async () => {
    const mixed = new Soundtrack(
      film({ voices: [voice({ atMs: 1000, endMs: 1800, fromMs: 200, toMs: 1000 })] }),
      sources({ voice: counting(1000) }),
    );
    const [left] = await mixed.stretch(0, at(2000));
    expect(left![at(990)]).toBe(0);
    // A tenth of a second in, it is a tenth of a second past the trimmed end.
    expect(left![at(1100)]).toBeCloseTo(0.0003, 6);
    expect(left![at(1801)]).toBe(0);
  });

  it("is the same whichever way it is asked for", async () => {
    const laid = film({
      voices: [voice({ atMs: 300, endMs: 1300 })],
      speech: [{ fromMs: 300, toMs: 1300 }],
      clips: [
        clip({
          lane: "music",
          kind: "sunny",
          len: 3500,
          fromMs: 100,
          toMs: 3600,
          fadeOut: 900,
          amount: 60,
        }),
        clip({ id: "c2", kind: "whoosh", fromMs: 1210, toMs: 1730 }),
      ],
    });
    const whole = await new Soundtrack(laid, sources({ voice: steady(1000, 0.4) })).stretch(
      0,
      at(4000),
    );
    const parts = new Soundtrack(laid, sources({ voice: steady(1000, 0.4) }));
    const size = 12_000;
    // From the last to the first, as somebody going back along the film does.
    for (let from = at(4000) - size; from >= 0; from -= size) {
      const part = await parts.stretch(from, size);
      part.forEach((channel, side) => {
        for (let i = 0; i < size; i += 97)
          expect(channel[i]).toBeCloseTo(whole[side]![from + i]!, 5);
      });
    }
  });

  it("has a sound file from where it was cut, and nothing past its end", async () => {
    const mixed = new Soundtrack(
      film({ clips: [clip({ skip: 400, fromMs: 500, toMs: 1500 })] }),
      sources({ file: counting(1000) }),
    );
    const [left] = await mixed.stretch(0, at(2000));
    expect(left![at(600)]).toBeCloseTo(0.0005, 6);
    expect(left![at(1101)]).toBe(0);
  });

  it("is silent, and not broken, where a sound is one this has never heard of", async () => {
    const mixed = new Soundtrack(film({ clips: [clip({ kind: "trombone" })] }), sources({}));
    const [left] = await mixed.stretch(0, 4800);
    expect(left!.every((sample) => sample === 0)).toBe(true);
  });

  it("names the scenes whose voice cannot be read", async () => {
    const laid = film({
      voices: [voice({ index: 0 }), voice({ index: 4, frameId: "five", atMs: 2000, endMs: 3000 })],
    });
    const mixed = new Soundtrack(laid, {
      voice: (id) => Promise.resolve(id === "five" ? null : steady(10, 0)),
      file: () => Promise.resolve(null),
    });
    expect(await mixed.unheard()).toEqual([4]);
  });
});

describe("loudness", () => {
  it("of music goes down before a voice, stays down in it, and comes back after", () => {
    const speech = [{ fromMs: 1000, toMs: 2000 }];
    expect(roomFor(speech, 700)).toBe(1);
    expect(roomFor(speech, 1000)).toBeCloseTo(0.38);
    expect(roomFor(speech, 1999)).toBeCloseTo(0.38);
    expect(roomFor(speech, 2300)).toBeGreaterThan(0.5);
    expect(roomFor(speech, 2700)).toBe(1);
  });

  it("of a clip comes in and goes out by its fades, and is nothing outside it", () => {
    const faded = clip({ fadeIn: 200, fadeOut: 400, amount: 50 });
    expect(loudnessAt(faded, 0)).toBe(0);
    expect(loudnessAt(faded, 100)).toBeCloseTo(0.125);
    expect(loudnessAt(faded, 400)).toBe(0.5);
    expect(loudnessAt(faded, 800)).toBeCloseTo(0.125);
    expect(loudnessAt(faded, 1000)).toBe(0);
  });

  it("of everything together never passes full, and is left alone under the knee", () => {
    expect(held(0.5)).toBe(0.5);
    expect(held(-0.82)).toBe(-0.82);
    expect(held(3)).toBeLessThanOrEqual(1);
    expect(held(0.95)).toBeGreaterThan(held(0.9));
  });
});

describe("a clip that was cut", () => {
  it.each(["success", "sunny"])(
    "%s goes on where it was, and is heard as if it were whole",
    async (kind) => {
      const lane = kind === "sunny" ? "music" : "sfx";
      const whole = film({ clips: [clip({ kind, lane, toMs: 900, len: 900 })] });
      const second = clip({ kind, lane, fromMs: 400, toMs: 900, len: 500, skip: 400 });
      const [left] = await new Soundtrack(whole, sources({})).stretch(at(450), 2000);
      const [right] = await new Soundtrack(film({ clips: [second] }), sources({})).stretch(
        at(450),
        2000,
      );
      expect(left!.some((sample) => Math.abs(sample) > 0.001)).toBe(true);
      left!.forEach((sample, n) => expect(right![n]).toBeCloseTo(sample, 5));
    },
  );
});

it("reads each of many files once, when all are heard at the same time", async () => {
  let reads = 0;
  const clips = Array.from({ length: 7 }, (_, n) =>
    clip({ frameId: `f${n}`, toMs: 3000, len: 3000 }),
  );
  const track = new Soundtrack(film({ clips }), {
    voice: () => Promise.resolve(null),
    file: () => {
      reads += 1;
      return Promise.resolve(steady(3000, 0.01));
    },
  });
  for (let from = 0; from < 5; from++) await track.stretch(at(from * 100), at(100));
  expect(reads).toBe(7);
});

it("says which scene's sound file cannot be read, before anything is made", async () => {
  const clips = [clip({ index: 2 }), clip({ id: "c2", index: 2 }), clip({ kind: "pop", index: 0 })];
  expect(await new Soundtrack(film({ clips }), sources({})).unheard()).toEqual([2]);
  expect(await new Soundtrack(film({ clips }), sources({ file: steady(10, 1) })).unheard()).toEqual(
    [],
  );
});
