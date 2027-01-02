/**
 * What each effect of the timeline does at a moment, in numbers: how the picture is moved,
 * and what is laid over it and how strongly. `paint.ts` is what puts them on a canvas.
 *
 * Effects **stack**: every clip on the track at a moment adds its own, whatever its kind, and
 * two of one kind are twice as strong. Nothing here knows what time it was before, so a
 * moment looked at is the moment as it is played, and as it is downloaded.
 *
 * Pure. No oracle: Excalidraw makes no film.
 */

import type { LaidClip } from "./lay.ts";

/** Each effect, how long it is laid for, and the ends it is laid with. */
const MADE = {
  fadeIn: { ms: 600, edge: 0 },
  fadeOut: { ms: 600, edge: 0 },
  flash: { ms: 260, edge: 0 },
  zoomIn: { ms: 4000, edge: 0 },
  zoomOut: { ms: 4000, edge: 0 },
  punch: { ms: 500, edge: 0 },
  shake: { ms: 500, edge: 0 },
  blur: { ms: 1000, edge: 200 },
  vignette: { ms: 4000, edge: 300 },
  grain: { ms: 4000, edge: 0 },
  mono: { ms: 3000, edge: 250 },
  warm: { ms: 4000, edge: 300 },
  cold: { ms: 4000, edge: 300 },
  letterbox: { ms: 4000, edge: 400 },
} as const;

export type EffectKind = keyof typeof MADE;
export const EFFECT_KINDS = Object.keys(MADE) as EffectKind[];
export const isEffectKind = (kind: string): kind is EffectKind => Object.hasOwn(MADE, kind);
/** How long an effect is laid for, and how long it then takes to come in and to go. */
export const effectFacts = (kind: EffectKind): { ms: number; edge: number } => MADE[kind];

/** The picture at a moment: how it is moved, and how much of each thing is laid on it. */
export interface Look {
  scale: number;
  /** In shares of the picture's width and height. */
  dx: number;
  dy: number;
  /** All of these 0 to 1: nothing, to all of it. */
  blur: number;
  mono: number;
  warm: number;
  cold: number;
  vignette: number;
  grain: number;
  letterbox: number;
  white: number;
  black: number;
}

export const PLAIN: Look = {
  scale: 1,
  dx: 0,
  dy: 0,
  blur: 0,
  mono: 0,
  warm: 0,
  cold: 0,
  vignette: 0,
  grain: 0,
  letterbox: 0,
  white: 0,
  black: 0,
};

const ease = (share: number): number => share * share * (3 - 2 * share);

/** How much of an effect there is at `ms`: its strength, less near ends that come and go. */
function strength(clip: LaidClip, ms: number): number {
  const comes = clip.fadeIn > 0 ? Math.min(1, (ms - clip.fromMs) / clip.fadeIn) : 1;
  const goes = clip.fadeOut > 0 ? Math.min(1, (clip.toMs - ms) / clip.fadeOut) : 1;
  return (clip.amount / 100) * ease(Math.min(comes, goes));
}

/** How far the slow zooms go, a punch jumps and a shake shakes, as made. */
const ZOOM = 0.14;
const PUNCH = 0.1;
const SHAKE = 0.012;

/** What the clips of the effects track make of the picture at `ms` of the film. */
export function lookAt(clips: readonly LaidClip[], ms: number): Look {
  const look = { ...PLAIN };
  let shaken = 0;
  for (const clip of clips) {
    if (clip.fromMs > ms) break;
    if (clip.lane !== "fx" || ms >= clip.toMs || !isEffectKind(clip.kind)) continue;
    const share = (ms - clip.fromMs) / (clip.toMs - clip.fromMs);
    const much = strength(clip, ms);
    const { kind } = clip;
    if (kind === "zoomIn") look.scale *= 1 + ZOOM * much * ease(share);
    else if (kind === "zoomOut") look.scale *= 1 + ZOOM * much * (1 - ease(share));
    else if (kind === "punch")
      look.scale *= 1 + PUNCH * much * Math.exp(-5 * share) * Math.min(1, share * 12);
    else if (kind === "shake") {
      const left = SHAKE * much * (1 - share);
      const seconds = (ms - clip.fromMs) / 1000;
      look.dx += left * Math.sin(seconds * 71) * Math.cos(seconds * 23);
      look.dy += left * Math.cos(seconds * 83) * Math.sin(seconds * 31 + 1);
      shaken += left;
    } else if (kind === "flash") look.white = Math.max(look.white, much * (1 - share) ** 2);
    else if (kind === "fadeIn") look.black = Math.max(look.black, much * (1 - ease(share)));
    else if (kind === "fadeOut") look.black = Math.max(look.black, much * ease(share));
    else look[kind] += much;
  }
  // A picture that is shaken is brought a little nearer, or its edge would be seen.
  look.scale *= 1 + 2 * shaken;
  for (const kind of [
    "blur",
    "mono",
    "warm",
    "cold",
    "vignette",
    "grain",
    "letterbox",
    "white",
    "black",
  ] as const) {
    look[kind] = Math.min(1, Math.max(0, look[kind]));
  }
  return look;
}
