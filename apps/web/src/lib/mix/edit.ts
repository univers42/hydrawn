/**
 * What is done to the film on the timeline's tracks, as what has to be written for it:
 * which scenes' mixes, and what each becomes (`mix.ts`). A drag, a cut, a sound laid — each
 * is one {@link Edit}, and one step of undo (`engine.setSceneMixes`).
 *
 * A clip is the scene's it begins in. Moved before or after that scene it becomes another's,
 * so that it goes wherever the scene it is heard with goes. The one that cannot is a sound
 * file's: the file is on its scene, and the clip stays with it.
 *
 * Pure.
 */

import { effectFacts, isEffectKind } from "./effects.ts";
import { MUSIC_AMOUNT } from "./beds.ts";
import {
  FILE_KIND,
  LEAST_CLIP_MS,
  NO_MIX,
  freshId,
  hasStart,
  keptClip,
  splitClip,
  withClip,
  withPieces,
  withoutClip,
  type Captions,
  type Clip,
  type Lane,
  type SceneMix,
} from "./mix.ts";
import {
  atSpeed,
  cutAt,
  endedAt,
  placedPieces,
  wholeMs,
  withoutPiece,
  type CutScene,
  type PlacedPiece,
} from "./pieces.ts";
import { isSoundKind, soundFacts } from "./synth.ts";

/** A scene as the tracks need it: where it is in the film, and how it is made up. */
export interface EditScene extends CutScene {
  frameId: string;
  startMs: number;
  lengthMs: number;
}

export type Mixes = ReadonlyMap<string, SceneMix>;
export const NO_MIXES: Mixes = new Map();

/** Which clip: on which scene, and its name there. */
export interface ClipRef {
  frameId: string;
  id: string;
}

export interface Edit {
  /** What each scene's mix becomes: none but these are written. */
  write: [frameId: string, mix: SceneMix][];
  /** The clip that was touched, by the name it has now. */
  clip: ClipRef | null;
}

export const mixOf = (mixes: Mixes, frameId: string): SceneMix => mixes.get(frameId) ?? NO_MIX;

/** The scene that is on at `ms` of the film, or about to be; the first before it all. */
export function sceneAt(scenes: readonly EditScene[], ms: number): EditScene | null {
  let on = scenes[0] ?? null;
  for (const scene of scenes) if (scene.startMs <= ms) on = scene;
  return on;
}

/** What is asked for when a clip is laid, before it is known where. */
export type NewClip = Omit<Clip, "id" | "at">;

/** A clip of `kind` as it is first laid, `leftMs` before the film's end. */
export function newClip(lane: Lane, kind: string, leftMs: number, fileMs = 0): NewClip {
  const clip = { lane, kind, amount: 100, fadeIn: 0, fadeOut: 0, skip: 0 };
  if (isEffectKind(kind)) {
    const { ms, edge } = effectFacts(kind);
    return { ...clip, len: ms, fadeIn: edge, fadeOut: edge };
  }
  if (isSoundKind(kind)) return { ...clip, len: soundFacts(kind).ms };
  // Music is laid to the end of the film, and goes out with it.
  const len = Math.max(1000, kind === FILE_KIND ? Math.min(fileMs, leftMs) : leftMs);
  const ends = Math.min(1500, len / 4);
  return lane === "music"
    ? { ...clip, len, amount: MUSIC_AMOUNT, fadeIn: Math.min(400, len / 4), fadeOut: ends }
    : { ...clip, len };
}

/** The longest a clip may be: as long as there is of what it is. */
function mostMs(mix: SceneMix, clip: Clip): number {
  if (clip.kind === FILE_KIND)
    return Math.max(LEAST_CLIP_MS, (mix.file?.ms ?? Infinity) - clip.skip);
  if (isSoundKind(clip.kind) && !soundFacts(clip.kind).bed)
    return Math.max(LEAST_CLIP_MS, soundFacts(clip.kind).ms - clip.skip);
  return Infinity;
}

/** `clip` laid at `ms` of the film, on the scene that is on then. */
export function laidAt(
  scenes: readonly EditScene[],
  mixes: Mixes,
  clip: NewClip,
  ms: number,
): Edit | null {
  const scene = sceneAt(scenes, ms);
  if (!scene) return null;
  const mix = mixOf(mixes, scene.frameId);
  const id = freshId(mix);
  const at = Math.max(0, Math.round(ms - scene.startMs));
  return {
    write: [[scene.frameId, withClip(mix, { ...clip, id, at })]],
    clip: { frameId: scene.frameId, id },
  };
}

function found(mixes: Mixes, { frameId, id }: ClipRef): { mix: SceneMix; clip: Clip } | null {
  const mix = mixOf(mixes, frameId);
  const clip = mix.clips.find((each) => each.id === id);
  return clip ? { mix, clip } : null;
}

/** As near the film's end as a clip may begin: it can still be seen there, and picked. */
const NEAR_END_MS = 100;
const endOf = (scenes: readonly EditScene[]): number =>
  Math.max(0, ...scenes.map((scene) => scene.startMs + scene.lengthMs));

/** The clip begun at `ms` of the film instead. */
export function movedTo(
  scenes: readonly EditScene[],
  mixes: Mixes,
  ref: ClipRef,
  askedMs: number,
): Edit | null {
  const had = found(mixes, ref);
  const own = scenes.find((scene) => scene.frameId === ref.frameId);
  const ms = Math.min(Math.max(0, askedMs), Math.max(0, endOf(scenes) - NEAR_END_MS));
  const to = sceneAt(scenes, ms);
  if (!had || !own || !to) return null;
  const { mix, clip } = had;
  if (to.frameId === ref.frameId || clip.kind === FILE_KIND) {
    const at = Math.max(0, Math.round(ms - own.startMs));
    return at === clip.at
      ? null
      : { write: [[ref.frameId, withClip(mix, { ...clip, at })]], clip: ref };
  }
  const there = mixOf(mixes, to.frameId);
  const id = freshId(there);
  const at = Math.max(0, Math.round(ms - to.startMs));
  return {
    write: [
      [ref.frameId, withoutClip(mix, ref.id)],
      [to.frameId, withClip(there, { ...clip, id, at })],
    ],
    clip: { frameId: to.frameId, id },
  };
}

/**
 * The clip made to begin or to end at `ms` of the film, its other end where it was. Of a
 * sound file, or a sound made once, what is taken off its start is not heard: the rest stays
 * where it is. Music goes round, and begins where it did.
 */
export function endedTo(
  scenes: readonly EditScene[],
  mixes: Mixes,
  ref: ClipRef,
  end: "start" | "end",
  ms: number,
): Edit | null {
  const had = found(mixes, ref);
  const own = scenes.find((scene) => scene.frameId === ref.frameId);
  if (!had || !own) return null;
  const { mix, clip } = had;
  const asked = Math.round(ms - own.startMs);
  let next: Clip;
  if (end === "end") {
    const len = Math.min(mostMs(mix, clip), Math.max(LEAST_CLIP_MS, asked - clip.at));
    next = { ...clip, len };
  } else {
    const stops = clip.at + clip.len;
    const once = clip.kind === FILE_KIND || (isSoundKind(clip.kind) && hasStart(clip));
    const least = once ? clip.at - clip.skip : 0;
    const at = Math.min(stops - LEAST_CLIP_MS, Math.max(0, least, asked));
    const skip = once ? clip.skip + at - clip.at : clip.skip;
    next = { ...clip, at, len: stops - at, skip };
  }
  if (next.at === clip.at && next.len === clip.len) return null;
  return { write: [[ref.frameId, withClip(mix, next)]], clip: ref };
}

/** The clip with its volume, its strength or its fades changed. */
export function patched(
  mixes: Mixes,
  ref: ClipRef,
  patch: Partial<Pick<Clip, "amount" | "fadeIn" | "fadeOut">>,
): Edit | null {
  const had = found(mixes, ref);
  if (!had) return null;
  const next = keptClip({ ...had.clip, ...patch });
  if (JSON.stringify(next) === JSON.stringify(had.clip)) return null;
  return { write: [[ref.frameId, withClip(had.mix, next)]], clip: ref };
}

export function removed(mixes: Mixes, ref: ClipRef): Edit | null {
  const had = found(mixes, ref);
  return had && { write: [[ref.frameId, withoutClip(had.mix, ref.id)]], clip: null };
}

/** The clip again, after itself; `null` where the film is over by then. */
export function repeated(scenes: readonly EditScene[], mixes: Mixes, ref: ClipRef): Edit | null {
  const had = found(mixes, ref);
  const own = scenes.find((scene) => scene.frameId === ref.frameId);
  if (!had || !own) return null;
  const { mix, clip } = had;
  const at = clip.at + clip.len;
  if (own.startMs + at > endOf(scenes) - LEAST_CLIP_MS) return null;
  const id = freshId(mix);
  return {
    write: [[ref.frameId, withClip(mix, { ...clip, id, at })]],
    clip: { frameId: ref.frameId, id },
  };
}

/** The clip cut in two at `ms` of the film. */
export function splitAt(
  scenes: readonly EditScene[],
  mixes: Mixes,
  ref: ClipRef,
  ms: number,
): Edit | null {
  const had = found(mixes, ref);
  const own = scenes.find((scene) => scene.frameId === ref.frameId);
  if (!had || !own) return null;
  const next = splitClip(had.mix, ref.id, ms - own.startMs - had.clip.at);
  return next && { write: [[ref.frameId, next]], clip: ref };
}

/** The piece of a scene that is on at `ms` of the film, and how many it is cut into. */
export function pieceAt(
  scenes: readonly EditScene[],
  ms: number,
): { scene: EditScene; piece: PlacedPiece; count: number } | null {
  const scene = sceneAt(scenes, ms);
  if (!scene) return null;
  const pieces = placedPieces(scene);
  const into = ms - scene.startMs;
  const piece = pieces.filter((each) => each.atMs <= into).at(-1) ?? pieces[0]!;
  return { scene, piece, count: pieces.length };
}

const cutTo = (mixes: Mixes, scene: EditScene, pieces: ReturnType<typeof cutAt>): Edit | null =>
  pieces && {
    write: [[scene.frameId, withPieces(mixOf(mixes, scene.frameId), pieces, wholeMs(scene))]],
    clip: null,
  };

/** The scene that is on at `ms` cut in two there. */
export function sceneCut(scenes: readonly EditScene[], mixes: Mixes, ms: number): Edit | null {
  const scene = sceneAt(scenes, ms);
  return scene && cutTo(mixes, scene, cutAt(scene, ms - scene.startMs));
}

/** The piece that is on at `ms`, left out of the film. */
export function pieceRemoved(scenes: readonly EditScene[], mixes: Mixes, ms: number): Edit | null {
  const on = pieceAt(scenes, ms);
  return on && cutTo(mixes, on.scene, withoutPiece(on.scene, on.piece.index));
}

/** The piece that is on at `ms`, played `speed` times as fast. */
export function pieceSpeed(
  scenes: readonly EditScene[],
  mixes: Mixes,
  ms: number,
  speed: number,
): Edit | null {
  const on = pieceAt(scenes, ms);
  return on && cutTo(mixes, on.scene, atSpeed(on.scene, on.piece.index, speed));
}

/** A scene that is cut, made to last `askedMs`. */
export function sceneEnded(scene: EditScene, mixes: Mixes, askedMs: number): Edit | null {
  return cutTo(mixes, scene, endedAt(scene, askedMs));
}

/** All of a scene again, as it was drawn. */
export function uncut(mixes: Mixes, frameId: string): Edit | null {
  const mix = mixOf(mixes, frameId);
  return mix.pieces.length === 0
    ? null
    : { write: [[frameId, { ...mix, pieces: [] }]], clip: null };
}

/** The film's words written this way: on every scene, so that they stay the film's. */
export function captioned(scenes: readonly EditScene[], mixes: Mixes, captions: Captions): Edit {
  const kept = captions.look === "none" ? null : captions;
  return {
    write: scenes.map(({ frameId }) => [frameId, { ...mixOf(mixes, frameId), captions: kept }]),
    clip: null,
  };
}

/** The film's words put elsewhere in one scene, or left out of it; `null`: as in the film. */
export function captionedHere(
  mixes: Mixes,
  frameId: string,
  captionsHere: SceneMix["captionsHere"],
): Edit {
  return { write: [[frameId, { ...mixOf(mixes, frameId), captionsHere }]], clip: null };
}

/** The scene a sound file begun at `ms` is kept on: the nearest before it with room for one. */
export function sceneForFile(
  scenes: readonly EditScene[],
  mixes: Mixes,
  ms: number,
): EditScene | null {
  const before = scenes.filter((scene) => scene.startMs <= ms || scene === scenes[0]);
  return before.reverse().find((scene) => mixOf(mixes, scene.frameId).file === null) ?? null;
}

/** Each clip of a track in a row of its own where they overlap: as few rows as hold them. */
export function rowsOf(
  clips: readonly { fromMs: number; toMs: number }[],
  most: number,
): { row: number[]; rows: number } {
  const ends: number[] = [];
  const row = clips.map(({ fromMs, toMs }) => {
    const free = ends.findIndex((end) => end <= fromMs);
    const at = free >= 0 ? free : Math.min(ends.length, most - 1);
    ends[at] = Math.max(ends[at] ?? 0, toMs);
    return at;
  });
  return { row, rows: Math.max(1, ends.length) };
}

/** The nearest of `marks` within `reach` of where a dragged clip's ends are: how far to it. */
export function snapBy(ends: readonly number[], marks: readonly number[], reach: number): number {
  let best = 0;
  let near = reach;
  for (const end of ends) {
    for (const mark of marks) {
      const far = Math.abs(mark - end);
      if (far < near) [near, best] = [far, mark - end];
    }
  }
  return best;
}
