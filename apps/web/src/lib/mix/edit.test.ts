import { describe, expect, it } from "vitest";
import * as edit from "./edit.ts";
import { NO_MIX, type Clip, type SceneMix } from "./mix.ts";

const scene = (frameId: string, startMs: number, lengthMs = 2000): edit.EditScene => ({
  frameId,
  startMs,
  lengthMs,
  drawMs: 500,
  holdMs: lengthMs - 500,
});
const scenes = [scene("one", 0), scene("two", 2000), scene("three", 4500)];
const clip = (patch: Partial<Clip> = {}): Clip => ({
  id: "c1",
  lane: "sfx",
  kind: "rain",
  at: 500,
  len: 1000,
  amount: 100,
  fadeIn: 0,
  fadeOut: 0,
  skip: 0,
  ...patch,
});
const on = (frameId: string, patch: Partial<SceneMix>): edit.Mixes =>
  new Map([[frameId, { ...NO_MIX, ...patch }]]);
const written = (done: edit.Edit | null) => new Map(done!.write);

describe("a clip laid at the mark", () => {
  it("is on the scene that is on then, counted from its start", () => {
    const done = edit.laidAt(scenes, new Map(), edit.newClip("sfx", "pop", 4000), 2300)!;
    expect(done.clip).toEqual({ frameId: "two", id: "c1" });
    expect(written(done).get("two")!.clips[0]).toMatchObject({ at: 300, kind: "pop", len: 110 });
  });

  it("during a glide is on the scene before it, past its end", () => {
    expect(
      edit.laidAt(scenes, new Map(), edit.newClip("fx", "flash", 9), 4200)!.clip!.frameId,
    ).toBe("two");
  });

  it("is music to the end of the film, quieter than a voice, and goes out with it", () => {
    const music = edit.newClip("music", "sunny", 20_000);
    expect(music).toMatchObject({ len: 20_000, amount: 55, fadeOut: 1500 });
    expect(edit.newClip("music", "file", 20_000, 8000).len).toBe(8000);
  });

  it("is nowhere on a board with no scene", () => {
    expect(edit.laidAt([], new Map(), edit.newClip("fx", "flash", 9), 0)).toBeNull();
  });
});

describe("a clip that is moved", () => {
  it("stays its scene's inside it, and is the next one's past it", () => {
    const mixes = on("one", { clips: [clip()] });
    const near = edit.movedTo(scenes, mixes, { frameId: "one", id: "c1" }, 900)!;
    expect(written(near).get("one")!.clips[0]!.at).toBe(900);
    const far = edit.movedTo(scenes, mixes, { frameId: "one", id: "c1" }, 2100)!;
    expect(written(far).get("one")!.clips).toEqual([]);
    expect(written(far).get("two")!.clips[0]).toMatchObject({ at: 100, kind: "rain" });
    expect(far.clip!.frameId).toBe("two");
  });

  it("is not written to when it is where it was", () => {
    expect(
      edit.movedTo(scenes, on("one", { clips: [clip()] }), { frameId: "one", id: "c1" }, 500),
    ).toBeNull();
  });

  it("of a sound file stays on the scene that has the file", () => {
    const mixes = on("two", { clips: [clip({ kind: "file" })], file: { name: "a.mp3", ms: 9000 } });
    const done = edit.movedTo(scenes, mixes, { frameId: "two", id: "c1" }, 5000)!;
    expect(written(done).get("two")!.clips[0]!.at).toBe(3000);
    const back = edit.movedTo(scenes, mixes, { frameId: "two", id: "c1" }, 100)!;
    expect(written(back).get("two")!.clips[0]!.at).toBe(0);
  });
});

describe("a clip whose end is dragged", () => {
  const ref = { frameId: "one", id: "c1" };
  it("ends or begins there, its other end where it was", () => {
    const mixes = on("one", { clips: [clip()] });
    expect(
      written(edit.endedTo(scenes, mixes, ref, "end", 1900)).get("one")!.clips[0],
    ).toMatchObject({ at: 500, len: 1400 });
    expect(
      written(edit.endedTo(scenes, mixes, ref, "start", 800)).get("one")!.clips[0],
    ).toMatchObject({ at: 800, len: 700 });
    expect(written(edit.endedTo(scenes, mixes, ref, "start", 9000)).get("one")!.clips[0]!.len).toBe(
      60,
    );
  });

  it("of a file leaves out its start, and has no more than there is of it", () => {
    const mixes = on("one", {
      clips: [clip({ kind: "file", skip: 200 })],
      file: { name: "a", ms: 1500 },
    });
    const later = written(edit.endedTo(scenes, mixes, ref, "start", 800)).get("one")!.clips[0]!;
    expect([later.at, later.len, later.skip]).toEqual([800, 700, 500]);
    const earlier = written(edit.endedTo(scenes, mixes, ref, "start", 0)).get("one")!.clips[0]!;
    expect([earlier.at, earlier.len, earlier.skip]).toEqual([300, 1200, 0]);
    expect(written(edit.endedTo(scenes, mixes, ref, "end", 9000)).get("one")!.clips[0]!.len).toBe(
      1300,
    );
  });

  it("of a sound that is as long as it is cannot be made longer", () => {
    const mixes = on("one", { clips: [clip({ kind: "pop", len: 110 })] });
    expect(edit.endedTo(scenes, mixes, ref, "end", 1900)).toBeNull();
  });
});

describe("a scene cut at the mark", () => {
  it("is two pieces, and the one under the mark can go or be faster", () => {
    const mixes = written(edit.sceneCut(scenes, new Map(), 2800));
    expect(mixes.get("two")!.pieces).toEqual([
      { from: 0, to: 800, speed: 1 },
      { from: 800, to: 2000, speed: 1 },
    ]);
    const cut = [scenes[0]!, { ...scenes[1]!, pieces: mixes.get("two")!.pieces }, scenes[2]!];
    expect(edit.pieceAt(cut, 2900)).toMatchObject({ count: 2, piece: { index: 1 } });
    expect(written(edit.pieceRemoved(cut, mixes, 2900)).get("two")!.pieces).toEqual([
      { from: 0, to: 800, speed: 1 },
    ]);
    expect(written(edit.pieceSpeed(cut, mixes, 2100, 2)).get("two")!.pieces[0]!.speed).toBe(2);
    expect(written(edit.uncut(mixes, "two")).get("two")!.pieces).toEqual([]);
  });

  it("keeps the clips that are on it", () => {
    const done = edit.sceneCut(scenes, on("two", { clips: [clip()] }), 2800);
    expect(written(done).get("two")!.clips).toHaveLength(1);
  });
});

it("writes the captions on every scene, and takes them off every scene", () => {
  const captions = { look: "pop", place: "middle", size: 100 } as const;
  const mixes = written(edit.captioned(scenes, new Map(), captions));
  expect([...mixes.values()].map((mix) => mix.captions)).toEqual([captions, captions, captions]);
  const none = written(edit.captioned(scenes, mixes, { ...captions, look: "none" }));
  expect([...none.values()].every((mix) => mix.captions === null)).toBe(true);
});

it("keeps a sound file on the nearest scene before it that has none", () => {
  const file = { name: "a", ms: 1000 };
  expect(edit.sceneForFile(scenes, new Map(), 2500)!.frameId).toBe("two");
  expect(edit.sceneForFile(scenes, on("two", { file }), 2500)!.frameId).toBe("one");
  expect(edit.sceneForFile([scenes[0]!], on("one", { file }), 2500)).toBeNull();
});

it("gives overlapping clips rows of their own, and no more than there are", () => {
  const spans = [
    [0, 10],
    [5, 15],
    [10, 20],
    [6, 30],
    [7, 9],
  ].map(([fromMs, toMs]) => ({ fromMs: fromMs!, toMs: toMs! }));
  expect(edit.rowsOf(spans, 3)).toEqual({ row: [0, 1, 0, 2, 2], rows: 3 });
  expect(edit.rowsOf([], 3).rows).toBe(1);
});

it("snaps the nearer of a clip's two ends to the nearest mark in reach", () => {
  expect(edit.snapBy([100, 400], [110, 395], 20)).toBe(-5);
  expect(edit.snapBy([100, 400], [200], 20)).toBe(0);
});

describe("the end of the film", () => {
  const ref = { frameId: "three", id: "c1" };
  it("is as far as a clip can be moved, so that it can still be seen and picked", () => {
    const mixes = on("three", { clips: [clip()] });
    const clips = written(edit.movedTo(scenes, mixes, ref, 99_000)).get("three")!.clips;
    expect(4500 + clips[0]!.at).toBeLessThan(6500);
  });

  it("has no room for a clip again after one that reaches it", () => {
    const mixes = on("three", { clips: [clip({ at: 500, len: 1500 })] });
    expect(edit.repeated(scenes, mixes, ref)).toBeNull();
    expect(edit.repeated(scenes, on("three", { clips: [clip({ at: 0 })] }), ref)).not.toBeNull();
  });
});

describe("a sound made once, cut in two", () => {
  it("has no more in its second part than is left of it", () => {
    const bell = clip({ kind: "success", at: 400, len: 300, skip: 400 });
    const ref = { frameId: "one", id: "c1" };
    const longer = edit.endedTo(scenes, on("one", { clips: [bell] }), ref, "end", 9000)!;
    const made = edit.newClip("sfx", "success", 9000).len;
    expect(written(longer).get("one")!.clips[0]!.len).toBe(made - 400);
    const earlier = edit.endedTo(scenes, on("one", { clips: [bell] }), ref, "start", 300)!;
    expect(written(earlier).get("one")!.clips[0]).toMatchObject({ at: 300, skip: 300 });
  });
});
