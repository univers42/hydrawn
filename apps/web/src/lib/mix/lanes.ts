/**
 * The tracks under the film's scenes, as they are drawn: which there are, which row of its
 * track each clip is in, and how high they stand together (`MixLanes.svelte`).
 *
 * Clips that overlap are **stacked**, each in a row of its own, so that none hides another:
 * three rows at the most, and then they share the last.
 *
 * Pure.
 */

import { rowsOf } from "./edit.ts";
import type { LaidClip, LaidFilm } from "./lay.ts";
import { LANES, type Lane } from "./mix.ts";

const MOST_ROWS = 3;

/** A row of a track, in pixels: a finger's on a tablet. */
export const rowPx = (tablet: boolean): number => (tablet ? 32 : 24);
/** The tools over the tracks. */
export const toolsPx = (tablet: boolean): number => (tablet ? 48 : 36);

export interface Track {
  lane: Lane | "captions";
  topPx: number;
  heightPx: number;
  clips: { clip: LaidClip; row: number }[];
}

/** The tracks from the top: the words, when they are written, and then every other. */
export function tracksOf(film: LaidFilm | null, tablet: boolean): Track[] {
  const row = rowPx(tablet);
  let topPx = 0;
  const track = (lane: Track["lane"], clips: LaidClip[]): Track => {
    const { row: rows, rows: count } = rowsOf(clips, MOST_ROWS);
    const made = {
      lane,
      topPx,
      heightPx: count * row,
      clips: clips.map((clip, at) => ({ clip, row: rows[at]! })),
    };
    topPx += made.heightPx;
    return made;
  };
  const words = film && film.captions.look !== "none" ? [track("captions", [])] : [];
  return [
    ...words,
    ...LANES.map((lane) => track(lane, film?.clips.filter((clip) => clip.lane === lane) ?? [])),
  ];
}

/** How much higher the timeline stands for its tracks and their tools. */
export function tracksPx(film: LaidFilm | null, tablet: boolean): number {
  const last = tracksOf(film, tablet).at(-1)!;
  return toolsPx(tablet) + last.topPx + last.heightPx;
}
