import { describe, expect, it } from "vitest";
import { lookAt, EFFECT_KINDS, effectFacts, PLAIN } from "./effects.ts";
import { captionLines, layFilm, paintsOver, soundsOver, type MixScene } from "./lay.ts";
import { NO_MIX, type Clip, type SceneMix } from "./mix.ts";

const clip = (patch: Partial<Clip>): Clip => ({
  id: "c1",
  lane: "fx",
  kind: "flash",
  at: 0,
  len: 500,
  amount: 100,
  fadeIn: 0,
  fadeOut: 0,
  skip: 0,
  ...patch,
});
const scene = (frameId: string, startMs: number, patch: Partial<MixScene> = {}): MixScene => ({
  frameId,
  startMs,
  lengthMs: 2000,
  note: "",
  voice: null,
  mix: NO_MIX,
  ...patch,
});
const mixed = (patch: Partial<SceneMix>): SceneMix => ({ ...NO_MIX, ...patch });

describe("the film laid out", () => {
  it("has each clip after its scene's start, past its end if it is long, and cut at the film's", () => {
    const film = layFilm(
      [
        scene("one", 0, {
          mix: mixed({ clips: [clip({ lane: "music", kind: "sunny", at: 1500, len: 9000 })] }),
        }),
        scene("two", 2600, {
          mix: mixed({ clips: [clip({ at: 100 }), clip({ id: "c2", at: 5000 })] }),
        }),
      ],
      4600,
    );
    expect(film.clips.map(({ kind, fromMs, toMs }) => [kind, fromMs, toMs])).toEqual([
      ["sunny", 1500, 4600],
      ["flash", 2700, 3200],
    ]);
  });

  it("takes a scene's clips along when the scene is somewhere else", () => {
    const mix = mixed({ clips: [clip({ at: 250 })] });
    const from = (startMs: number) =>
      layFilm([scene("one", startMs, { mix })], 9000).clips[0]!.fromMs;
    expect(from(4000) - from(0)).toBe(4000);
  });

  it("hears a voice from its scene's start, and no longer than its scene", () => {
    const film = layFilm(
      [scene("one", 1000, { voice: { fromMs: 300, toMs: 9000, gain: 1 } })],
      3000,
    );
    expect(film.voices.map(({ atMs, endMs }) => [atMs, endMs])).toEqual([[1000, 3000]]);
    expect(film.speech).toEqual([{ fromMs: 1000, toMs: 3000 }]);
  });
});

describe("the film's words", () => {
  const captions = { look: "clean", place: "bottom", size: 100 } as const;
  const voice = { fromMs: 0, toMs: 1500, gain: 1 };

  it("are what is said: a scene with no voice has a note, and not a line", () => {
    const film = layFilm(
      [
        scene("one", 0, { note: "Said aloud", voice, mix: mixed({ captions }) }),
        scene("two", 2000, { note: "End card, music only", mix: mixed({ captions }) }),
      ],
      4000,
    );
    expect(film.lines.map((line) => line.words.map((word) => word.text).join(" "))).toEqual([
      "Said aloud",
    ]);
  });

  it("are every sentence in a film nobody reads aloud, each in its scene", () => {
    const film = layFilm(
      [
        scene("one", 0, { note: "First", mix: mixed({ captions }) }),
        scene("two", 2500, { note: "Second" }),
      ],
      4500,
    );
    expect(film.lines).toHaveLength(2);
    expect(film.lines[1]!.fromMs).toBeGreaterThanOrEqual(2500);
    expect(film.lines[0]!.toMs).toBeLessThanOrEqual(2000);
  });

  it("go where a scene has them, and are off the picture of one that hides them", () => {
    const captions = { look: "clean", place: "bottom", size: 100 } as const;
    const scenes = [
      scene("one", 0, { note: "As the film.", mix: mixed({ captions }) }),
      scene("two", 2000, { note: "Above.", mix: mixed({ captions, captionsHere: "top" }) }),
      scene("three", 4000, { note: "Hidden.", mix: mixed({ captions, captionsHere: "none" }) }),
    ];
    expect(layFilm(scenes, 6000).lines.map(({ here, fromMs }) => [here, fromMs >= 2000])).toEqual([
      [null, false],
      ["top", true],
    ]);
    // Hidden is from the picture: it is said all the same, and the subtitles have it.
    expect(captionLines(scenes)).toHaveLength(3);
  });

  it("are not written until they are asked for", () => {
    const film = layFilm([scene("one", 0, { note: "Said aloud", voice })], 2000);
    expect(film.lines).toEqual([]);
    expect(paintsOver(film)).toBe(false);
    expect(soundsOver(film)).toBe(false);
  });
});

describe("the effects at a moment", () => {
  const laid = (...clips: Clip[]) =>
    layFilm([scene("one", 1000, { mix: mixed({ clips }) })], 9000).clips;

  it("are none outside their clips", () => {
    expect(lookAt(laid(clip({ kind: "blur" })), 999)).toEqual(PLAIN);
    expect(lookAt(laid(clip({ kind: "blur" })), 1500)).toEqual(PLAIN);
  });

  it("stack, two at a time or more", () => {
    const clips = laid(
      clip({ kind: "warm", len: 2000 }),
      clip({ id: "c2", kind: "vignette", len: 2000, amount: 50 }),
      clip({ id: "c3", kind: "zoomIn", len: 2000 }),
      clip({ id: "c4", kind: "zoomIn", len: 2000 }),
    );
    const look = lookAt(clips, 2900);
    expect(look).toMatchObject({ warm: 1, vignette: 0.5 });
    const once = lookAt(laid(clip({ kind: "zoomIn", len: 2000 })), 2900).scale;
    expect(look.scale).toBeCloseTo(once ** 2, 6);
  });

  it("go all the way: a fade out ends black and a fade in begins there", () => {
    expect(lookAt(laid(clip({ kind: "fadeOut" })), 1499).black).toBeGreaterThan(0.99);
    expect(lookAt(laid(clip({ kind: "fadeIn" })), 1000).black).toBe(1);
    expect(lookAt(laid(clip({ kind: "fadeIn" })), 1499).black).toBeLessThan(0.01);
  });

  it("never show the edge of the picture", () => {
    for (const kind of EFFECT_KINDS) {
      for (let ms = 1000; ms < 1500; ms += 7) {
        const look = lookAt(laid(clip({ kind, amount: 300 })), ms);
        const spare = (look.scale - 1) / 2;
        expect(Math.abs(look.dx)).toBeLessThanOrEqual(spare + 1e-9);
        expect(Math.abs(look.dy)).toBeLessThanOrEqual(spare + 1e-9);
      }
    }
  });

  it("each have a length to be laid with", () => {
    for (const kind of EFFECT_KINDS) expect(effectFacts(kind).ms).toBeGreaterThan(100);
  });
});

describe("effects at the same time", () => {
  it("add up, a flash and a fade as the others do", () => {
    for (const [kind, key] of [
      ["flash", "white"],
      ["fadeIn", "black"],
      ["fadeOut", "black"],
    ] as const) {
      const one = {
        ...clip({ kind, len: 1000, amount: 50 }),
        frameId: "one",
        index: 0,
        fromMs: 0,
        toMs: 1000,
      };
      const alone = lookAt([one], 500)[key];
      expect(alone).toBeGreaterThan(0);
      expect(lookAt([one, one], 500)[key], kind).toBeCloseTo(Math.min(1, alone * 2), 6);
    }
  });
});
