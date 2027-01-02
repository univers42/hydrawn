import { MAX_MIX_LENGTH } from "@drawnosaurus/contract";
import { describe, expect, it } from "vitest";
import {
  LEAST_CLIP_MS,
  MOST_CLIPS,
  NO_MIX,
  fits,
  hasRoom,
  freshId,
  readMix,
  splitClip,
  withClip,
  withPieces,
  withoutClip,
  writeMix,
  type Clip,
  type SceneMix,
} from "./mix.ts";

const clip = (patch: Partial<Clip> = {}): Clip => ({
  id: "c1",
  lane: "sfx",
  kind: "pop",
  at: 500,
  len: 1000,
  amount: 100,
  fadeIn: 0,
  fadeOut: 0,
  skip: 0,
  ...patch,
});

describe("a scene's mix, kept as text", () => {
  it("comes back as it was written", () => {
    const mix: SceneMix = {
      clips: [
        clip(),
        clip({
          id: "c2",
          lane: "music",
          kind: "file",
          at: 900,
          amount: 55,
          fadeIn: 300,
          fadeOut: 800,
          skip: 250,
        }),
      ],
      pieces: [
        { from: 0, to: 1200, speed: 1 },
        { from: 1800, to: 4000, speed: 1.5 },
      ],
      captions: { look: "karaoke", place: "top", size: 130 },
      captionsHere: "none",
      file: { name: "street.mp3", ms: 61_000 },
    };
    expect(readMix(writeMix(mix))).toEqual(mix);
  });

  it("says where its scene has the captions, and nothing it does not know", () => {
    const text = writeMix({ ...NO_MIX, captionsHere: "top" });
    expect(text).toBe('{"v":1,"here":"top"}');
    expect(readMix(text).captionsHere).toBe("top");
    expect(readMix('{"v":1,"here":"under the table"}').captionsHere).toBeNull();
  });

  it("is no text at all when it says nothing, so that the scene is as it was", () => {
    expect(writeMix(NO_MIX)).toBeNull();
    expect(writeMix({ ...NO_MIX, captions: { look: "none", place: "top", size: 100 } })).toBeNull();
  });

  it("says only what is not usual", () => {
    expect(writeMix(withClip(NO_MIX, clip()))).toBe(
      '{"v":1,"clips":[{"i":"c1","l":"sfx","k":"pop","t":500,"d":1000}]}',
    );
  });
});

describe("a mix somebody else wrote", () => {
  it.each(["", "nonsense", "[]", "7", "null", '{"clips":7,"cuts":{},"captions":[],"file":"x"}'])(
    "that is none (%j) is nothing, and throws nothing",
    (text) => expect(readMix(text)).toEqual(NO_MIX),
  );

  it("keeps what it can read of it, inside its bounds", () => {
    const text = JSON.stringify({
      clips: [
        { i: "a", l: "sfx", k: "pop", t: -5, d: 1e12, a: 9999, in: 5, out: -1 },
        { i: "a", l: "sfx", k: "ding", t: 0, d: 100 },
        { i: "b", l: "cellar", k: "pop", t: 0, d: 100 },
        { i: "c", l: "fx", k: "<script>", t: 0, d: 100 },
        { i: "d", l: "fx", k: "flash", t: "soon", d: null },
        null,
      ],
      captions: { look: "pop", place: "sideways", size: 9000 },
    });
    const mix = readMix(text);
    expect(mix.clips.map(({ id, at, len, amount }) => [id, at, len, amount])).toEqual([
      ["a", 0, 10_800_000, 300],
      ["d", 0, 1000, 100],
    ]);
    expect(mix.captions).toEqual({ look: "pop", place: "bottom", size: 200 });
  });

  it("with thousands of clips gives the first of them", () => {
    const many = Array.from({ length: 5000 }, (_, n) => ({
      i: `x${n}`,
      l: "fx",
      k: "flash",
      t: n,
      d: 90,
    }));
    expect(readMix(JSON.stringify({ clips: many })).clips).toHaveLength(MOST_CLIPS);
  });
});

describe("the clips on a scene", () => {
  it("are put in, changed and taken out by their name", () => {
    const one = withClip(NO_MIX, clip());
    const two = withClip(one, clip({ id: freshId(one), at: 900 }));
    expect(two.clips.map((each) => each.id)).toEqual(["c1", "c2"]);
    expect(withClip(two, clip({ amount: 40 })).clips.map((each) => each.amount)).toEqual([40, 100]);
    expect(withoutClip(two, "c1").clips.map((each) => each.id)).toEqual(["c2"]);
  });

  it("are given a name no other has, whichever has gone", () => {
    const mix = withoutClip(withClip(withClip(NO_MIX, clip()), clip({ id: "c2" })), "c1");
    expect(mix.clips.map((each) => each.id)).not.toContain(freshId(mix));
  });

  it("are split where asked, and a sound file goes on from where it was cut", () => {
    const mix = withClip(
      NO_MIX,
      clip({ kind: "file", lane: "music", fadeIn: 100, fadeOut: 200, skip: 50 }),
    );
    const parts = splitClip(mix, "c1", 400)!.clips;
    expect(
      parts.map(({ at, len, skip, fadeIn, fadeOut }) => [at, len, skip, fadeIn, fadeOut]),
    ).toEqual([
      [500, 400, 50, 100, 0],
      [900, 600, 450, 0, 200],
    ]);
  });

  it("are not split into a side too short to be one", () => {
    const mix = withClip(NO_MIX, clip());
    expect(splitClip(mix, "c1", LEAST_CLIP_MS - 1)).toBeNull();
    expect(splitClip(mix, "c1", 1000)).toBeNull();
    expect(splitClip(mix, "gone", 500)).toBeNull();
  });
});

describe("what is kept", () => {
  it("has no cuts for a scene that is played whole", () => {
    expect(withPieces(NO_MIX, [{ from: 0, to: 4000, speed: 1 }], 4000).pieces).toEqual([]);
  });

  it("has to be within what a board may hold, counted in bytes", () => {
    expect(fits(null)).toBe(true);
    expect(fits("a".repeat(MAX_MIX_LENGTH))).toBe(true);
    expect(fits("é".repeat(MAX_MIX_LENGTH / 2 + 1))).toBe(false);
  });
});

describe("a long film", () => {
  it("keeps music longer than a scene may be held", () => {
    const text = writeMix(withClip(NO_MIX, clip({ kind: "sunny", lane: "music", len: 720_000 })));
    expect(readMix(text).clips[0]!.len).toBe(720_000);
  });

  it("keeps the end of a cut in a scene longer than it may be held", () => {
    const pieces = [{ from: 0, to: 601_000, speed: 0.5 }];
    expect(readMix(writeMix({ ...NO_MIX, pieces })).pieces).toEqual(pieces);
  });

  it("goes on with a sound and with music where they were cut", () => {
    for (const kind of ["success", "sunny"]) {
      const parts = splitClip(withClip(NO_MIX, clip({ kind })), "c1", 400)!.clips;
      expect(
        parts.map((part) => part.skip),
        kind,
      ).toEqual([0, 400]);
    }
  });

  it("says when a scene has as many clips as it may", () => {
    const clips = Array.from({ length: MOST_CLIPS }, (_, n) => clip({ id: `c${n}` }));
    expect(hasRoom({ ...NO_MIX, clips })).toBe(true);
    expect(hasRoom({ ...NO_MIX, clips: [...clips, clip({ id: "more" })] })).toBe(false);
  });
});
