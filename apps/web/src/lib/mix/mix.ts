/**
 * What is laid over a scene in the finished film, as it is kept on its frame (`scene.mix`,
 * `engine/…/scene/mix.rs`): its cuts, its captions, and the clips on its tracks — effects,
 * sounds, music.
 *
 * **On the scene, and not at a time of the film.** A clip says how long after its scene
 * begins it does; so a scene that is moved, or one before it made longer, takes its clips
 * along. A clip may go on past its scene's end, as music does.
 *
 * The engine keeps the text and never reads it. This is the one reader and the one writer,
 * and it takes nothing on trust: a board is a file anybody may have written. What it does
 * not know it leaves out, and every number is brought inside its bounds.
 *
 * Pure. No oracle: Excalidraw makes no film.
 */

import { MAX_MIX_LENGTH, MAX_SCENE_HOLD_MS } from "@drawnosaurus/contract";
import { isWhole, keptPieces, type Piece } from "./pieces.ts";
import { isSoundKind, soundFacts } from "./synth.ts";

/** The tracks clips lie on, from the top. The scenes, their voices and the captions are not
 *  clips: those are the scenes' own. */
export const LANES = ["fx", "sfx", "music"] as const;
export type Lane = (typeof LANES)[number];

/** The sound file brought in on the clip's own scene (`engine.sceneTrack`). */
export const FILE_KIND = "file";

export interface Clip {
  /** Its own on its scene, and never used again there. */
  id: string;
  lane: Lane;
  /** Which effect, which sound, which music (`paint.ts`, `synth.ts`, `beds.ts`), or a file. */
  kind: string;
  /** How long after its scene begins, and for how long, in milliseconds. */
  at: number;
  len: number;
  /** How loud, or how strong, in percent of how it was made. */
  amount: number;
  /** How long it takes to come in and to go, in milliseconds. Sounds only. */
  fadeIn: number;
  fadeOut: number;
  /** Where in a sound file it begins: what a cut of it leaves out. */
  skip: number;
}

export const CAPTION_LOOKS = ["none", "karaoke", "pop", "clean", "typed"] as const;
export type CaptionLook = (typeof CAPTION_LOOKS)[number];
export const CAPTION_PLACES = ["bottom", "middle", "top"] as const;
export type CaptionPlace = (typeof CAPTION_PLACES)[number];
export const CAPTION_SIZES = [75, 100, 130] as const;

/** How the film's words are written on it. The film's, and so the same on every scene. */
export interface Captions {
  look: CaptionLook;
  place: CaptionPlace;
  /** In percent of the usual size. */
  size: number;
}

export interface SceneMix {
  clips: Clip[];
  /** What of the scene is played; empty is all of it. */
  pieces: Piece[];
  captions: Captions | null;
  /** Where the film's captions are in this one scene, where its drawing is in their way:
   *  somewhere else, or nowhere. `null` is where the film has them. */
  captionsHere: CaptionPlace | "none" | null;
  /** What the sound file on this scene is called, and how long it is. */
  file: { name: string; ms: number } | null;
}

export const NO_CAPTIONS: Captions = { look: "none", place: "bottom", size: 100 };
export const NO_MIX: SceneMix = {
  clips: [],
  pieces: [],
  captions: null,
  captionsHere: null,
  file: null,
};

/** The longest a clip may be: music is laid to the end of a film, which is many scenes. */
const MAX_CLIP_MS = 3 * 60 * 60 * 1000;
/** The shortest a clip may be made, and the most there may be on one scene. */
export const LEAST_CLIP_MS = 60;
export const MOST_CLIPS = 120;
export const MOST_AMOUNT = 300;
const MAX_KIND = 24;
const MAX_NAME = 80;

const number = (value: unknown, least: number, most: number, usual: number): number =>
  typeof value === "number" && Number.isFinite(value)
    ? Math.min(most, Math.max(least, Math.round(value)))
    : usual;

const word = <Word extends string>(value: unknown, known: readonly Word[]): Word | null =>
  known.find((each) => each === value) ?? null;

/** A clip inside its bounds, whatever was asked of it. */
export function keptClip(clip: Clip): Clip {
  const len = number(clip.len, LEAST_CLIP_MS, MAX_CLIP_MS, 1000);
  return {
    ...clip,
    at: number(clip.at, 0, MAX_SCENE_HOLD_MS, 0),
    len,
    amount: number(clip.amount, 0, MOST_AMOUNT, 100),
    fadeIn: number(clip.fadeIn, 0, len, 0),
    fadeOut: number(clip.fadeOut, 0, len, 0),
    skip: number(clip.skip, 0, MAX_CLIP_MS, 0),
  };
}

type Kept = Record<string, unknown>;
const asObject = (value: unknown): Kept | null =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Kept) : null;

function readClip(value: unknown, at: number): Clip[] {
  const said = asObject(value);
  const lane = word(said?.["l"], LANES);
  const kind = said?.["k"];
  if (!said || !lane || typeof kind !== "string" || !/^[a-z][a-zA-Z0-9]*$/.test(kind)) return [];
  if (kind.length > MAX_KIND) return [];
  const id = said["i"];
  return [
    keptClip({
      id: typeof id === "string" && /^[a-z0-9]{1,12}$/.test(id) ? id : `c${at}`,
      lane,
      kind,
      at: said["t"] as number,
      len: said["d"] as number,
      amount: (said["a"] ?? 100) as number,
      fadeIn: (said["in"] ?? 0) as number,
      fadeOut: (said["out"] ?? 0) as number,
      skip: (said["s"] ?? 0) as number,
    }),
  ];
}

const readPiece = (value: unknown): Piece[] => {
  if (!Array.isArray(value)) return [];
  const [from, to, speed = 1] = value as number[];
  // How long the scene is, this does not know: `playedPieces` ends it there.
  return keptPieces([{ from: from!, to: to!, speed }], Infinity);
};

function readCaptions(value: unknown): Captions | null {
  const said = asObject(value);
  const look = word(said?.["look"], CAPTION_LOOKS);
  if (!said || !look) return null;
  return {
    look,
    place: word(said["place"], CAPTION_PLACES) ?? NO_CAPTIONS.place,
    size: number(said["size"], 50, 200, 100),
  };
}

/** A scene's mix from the text kept on it; {@link NO_MIX} for none and for what is not one. */
export function readMix(text: string | undefined | null): SceneMix {
  if (!text) return NO_MIX;
  let said: Kept | null;
  try {
    said = asObject(JSON.parse(text));
  } catch {
    return NO_MIX;
  }
  if (!said) return NO_MIX;
  const clips = Array.isArray(said["clips"]) ? said["clips"] : [];
  const pieces = Array.isArray(said["cuts"]) ? said["cuts"] : [];
  const file = asObject(said["file"]);
  const seen = new Set<string>();
  return {
    clips: clips
      .slice(0, MOST_CLIPS)
      .flatMap((clip, at) => readClip(clip, at))
      .filter((clip) => !seen.has(clip.id) && seen.add(clip.id)),
    pieces: pieces.flatMap(readPiece),
    captions: readCaptions(said["captions"]),
    captionsHere: word(said["here"], [...CAPTION_PLACES, "none"] as const),
    file:
      file && typeof file["name"] === "string"
        ? { name: file["name"].slice(0, MAX_NAME), ms: number(file["ms"], 1, MAX_SCENE_HOLD_MS, 1) }
        : null,
  };
}

/** Only what is said: a board is smaller, and two that say the same are the same text. */
function clipText(clip: Clip): Kept {
  return {
    i: clip.id,
    l: clip.lane,
    k: clip.kind,
    t: clip.at,
    d: clip.len,
    ...(clip.amount === 100 ? {} : { a: clip.amount }),
    ...(clip.fadeIn ? { in: clip.fadeIn } : {}),
    ...(clip.fadeOut ? { out: clip.fadeOut } : {}),
    ...(clip.skip ? { s: clip.skip } : {}),
  };
}

/**
 * The text a mix is kept as; `null` for one that says nothing, which takes it away. Throws
 * nothing and cuts nothing: whether it fits is {@link fits}'.
 */
export function writeMix(mix: SceneMix): string | null {
  const said = {
    ...(mix.clips.length > 0
      ? { clips: [...mix.clips].sort((a, b) => a.at - b.at).map(clipText) }
      : {}),
    ...(mix.pieces.length > 0
      ? {
          cuts: mix.pieces.map(({ from, to, speed }) =>
            speed === 1
              ? [Math.round(from), Math.round(to)]
              : [Math.round(from), Math.round(to), speed],
          ),
        }
      : {}),
    ...(mix.captions && mix.captions.look !== "none" ? { captions: mix.captions } : {}),
    ...(mix.captionsHere ? { here: mix.captionsHere } : {}),
    ...(mix.file ? { file: mix.file } : {}),
  };
  return Object.keys(said).length === 0 ? null : JSON.stringify({ v: 1, ...said });
}

/** Whether a mix can be kept: the contract's bound, counted as the engine counts it. */
export const fits = (text: string | null): boolean =>
  text === null || new TextEncoder().encode(text).length <= MAX_MIX_LENGTH;

/** Whether every clip of `mix` would be read back: more than {@link MOST_CLIPS} are not. */
export const hasRoom = (mix: SceneMix): boolean => mix.clips.length <= MOST_CLIPS;

/**
 * Whether a clip is a stretch of something that has a beginning, which a part of it goes on
 * from: a file, a sound made once, music. A bed is made as long as its clip, and an effect is
 * its clip.
 */
export const hasStart = ({ lane, kind }: Pick<Clip, "lane" | "kind">): boolean =>
  lane !== "fx" && !(isSoundKind(kind) && soundFacts(kind).bed);

/** A name no clip of `mix` has. */
export function freshId(mix: SceneMix): string {
  const taken = new Set(mix.clips.map((clip) => clip.id));
  for (let n = mix.clips.length + 1; ; n++) {
    if (!taken.has(`c${n}`)) return `c${n}`;
  }
}

/** `mix` with `clip` in it: in place of the one of its name, or beside the others. */
export function withClip(mix: SceneMix, clip: Clip): SceneMix {
  const kept = keptClip(clip);
  const had = mix.clips.some((each) => each.id === clip.id);
  return {
    ...mix,
    clips: had
      ? mix.clips.map((each) => (each.id === clip.id ? kept : each))
      : [...mix.clips, kept],
  };
}

export const withoutClip = (mix: SceneMix, id: string): SceneMix => ({
  ...mix,
  clips: mix.clips.filter((clip) => clip.id !== id),
});

/**
 * `clip` cut in two, `atMs` after it began; `null` where a side would be too short. Of
 * what has a beginning, the second goes on from where the first stops.
 */
export function splitClip(mix: SceneMix, id: string, atMs: number): SceneMix | null {
  const clip = mix.clips.find((each) => each.id === id);
  const at = Math.round(atMs);
  if (!clip || at < LEAST_CLIP_MS || clip.len - at < LEAST_CLIP_MS) return null;
  const first = { ...clip, len: at, fadeOut: 0 };
  const second = {
    ...clip,
    id: freshId(mix),
    at: clip.at + at,
    len: clip.len - at,
    fadeIn: 0,
    skip: hasStart(clip) ? clip.skip + at : 0,
  };
  return withClip(withClip(mix, first), second);
}

/** `mix` with the scene's pieces; none kept for a scene played whole. */
export const withPieces = (mix: SceneMix, pieces: readonly Piece[], whole: number): SceneMix => ({
  ...mix,
  pieces: isWhole(pieces, whole) ? [] : [...pieces],
});
