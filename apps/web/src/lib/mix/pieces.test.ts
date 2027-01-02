import { describe, expect, it } from "vitest";
import {
  atSpeed,
  cutAt,
  drawnAt,
  endedAt,
  isWhole,
  keptPieces,
  placedPieces,
  sceneMs,
  withoutPiece,
  type CutScene,
} from "./pieces.ts";

/** Three seconds of drawing and one of hold. */
const whole: CutScene = { drawMs: 3000, holdMs: 1000 };
const cut = (pieces: [number, number, number?][]): CutScene => ({
  ...whole,
  pieces: pieces.map(([from, to, speed = 1]) => ({ from, to, speed })),
});

describe("a scene nobody has cut", () => {
  it("is as long as it is drawn and held, and shows the moment asked for", () => {
    expect(sceneMs(whole)).toBe(4000);
    expect(drawnAt(whole, 1234)).toBe(1234);
  });
});

describe("a scene that is cut", () => {
  it("lasts as long as its pieces, and goes from the end of one to the start of the next", () => {
    const scene = cut([
      [0, 1000],
      [2500, 4000],
    ]);
    expect(sceneMs(scene)).toBe(2500);
    expect(drawnAt(scene, 999)).toBe(999);
    expect(drawnAt(scene, 1000)).toBe(2500);
    expect(drawnAt(scene, 2000)).toBe(3500);
  });

  it("shows its last moment past its end, and never one that was left out", () => {
    expect(drawnAt(cut([[500, 1500]]), 9000)).toBe(1500);
  });

  it("plays a piece as fast as it is told to", () => {
    const scene = cut([
      [0, 2000, 2],
      [2000, 4000, 0.5],
    ]);
    expect(sceneMs(scene)).toBe(1000 + 4000);
    expect(drawnAt(scene, 500)).toBe(1000);
    expect(drawnAt(scene, 3000)).toBe(3000);
    expect(placedPieces(scene).map(({ atMs, lengthMs }) => [atMs, lengthMs])).toEqual([
      [0, 1000],
      [1000, 4000],
    ]);
  });

  it("is cut where it is played, and not where it was drawn", () => {
    expect(cutAt(cut([[0, 4000, 2]]), 500)).toEqual([
      { from: 0, to: 1000, speed: 2 },
      { from: 1000, to: 4000, speed: 2 },
    ]);
  });

  it("is not cut so near an end that one side is a flicker", () => {
    expect(cutAt(whole, 50)).toBeNull();
    expect(cutAt(whole, 3950)).toBeNull();
    expect(cutAt(whole, 4000)).toBeNull();
  });

  it("loses a piece, but never its last", () => {
    const pieces = cutAt(whole, 1000)!;
    expect(withoutPiece({ ...whole, pieces }, 0)).toEqual([{ from: 1000, to: 4000, speed: 1 }]);
    expect(withoutPiece(whole, 0)).toBeNull();
  });

  it("is given another speed in one piece and no other", () => {
    const pieces = atSpeed({ ...whole, pieces: cutAt(whole, 1000)! }, 1, 2);
    expect(pieces.map((piece) => piece.speed)).toEqual([1, 2]);
  });
});

describe("a cut scene whose end is dragged", () => {
  const scene = cut([
    [0, 1000],
    [2000, 3000],
  ]);

  it("ends where it is let go, as far as there is anything drawn", () => {
    expect(sceneMs({ ...whole, pieces: endedAt(scene, 1400) })).toBe(1400);
    expect(sceneMs({ ...whole, pieces: endedAt(scene, 60_000) })).toBe(3000);
  });

  it("loses the pieces past the end, and keeps one", () => {
    expect(endedAt(scene, 600)).toEqual([{ from: 0, to: 600, speed: 1 }]);
    expect(endedAt(scene, 0)).toHaveLength(1);
  });
});

describe("pieces that were written by somebody else", () => {
  it("are kept inside the scene, and dropped when nothing of them is in it", () => {
    const read = keptPieces(
      [
        { from: -50, to: 900, speed: 0 },
        { from: 5000, to: 6000, speed: 1 },
        { from: 2000, to: 1000, speed: 1 },
        { from: 3000, to: 9000, speed: 99 },
        { from: Number.NaN, to: 10, speed: 1 },
      ],
      4000,
    );
    expect(read).toEqual([
      { from: 0, to: 900, speed: 0.25 },
      { from: 3000, to: 4000, speed: 4 },
    ]);
  });

  it("that leave nothing are the whole scene, not an empty one", () => {
    expect(sceneMs(cut([[9000, 9900]]))).toBe(4000);
  });

  it("are nothing to keep when they are all of it", () => {
    expect(isWhole([], 4000)).toBe(true);
    expect(isWhole([{ from: 0, to: 4000, speed: 1 }], 4000)).toBe(true);
    expect(isWhole([{ from: 0, to: 4000, speed: 2 }], 4000)).toBe(false);
    expect(isWhole(cutAt(whole, 1000)!, 4000)).toBe(false);
  });
});
