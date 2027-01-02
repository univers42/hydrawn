/**
 * The mixes of the board's scenes as they are read from the engine, and what of them the
 * rest of the film needs: a scene that is cut lasts as long as what is played of it, for
 * whoever asks how long it is.
 */

import type { DrawEngine } from "@osionos/draw-engine/engine";
import type { ScenePlan } from "@osionos/draw-engine/types";
import type { ScenePlace } from "../export/videoExport.ts";
import type { Mixes } from "./edit.ts";
import type { MixScene } from "./lay.ts";
import { NO_MIX, readMix, type SceneMix } from "./mix.ts";
import type { Piece } from "./pieces.ts";

/** Mixes already read, by their text: a board says the same thing many times over. */
const MOST_READ = 600;
const read = new Map<string, SceneMix>();

function mixFrom(text: string): SceneMix {
  let mix = read.get(text);
  if (!mix) {
    if (read.size >= MOST_READ) read.clear();
    mix = readMix(text);
    read.set(text, mix);
  }
  return mix;
}

/** Every scene that has a mix, and what it is. */
export function readMixes(engine: Pick<DrawEngine, "sceneMixes">): Mixes {
  return new Map(
    engine
      .sceneMixes()
      .flatMap(({ frameId, mix }) => (mix ? [[frameId, mixFrom(mix)] as const] : [])),
  );
}

/** A scene of the engine's plan, and what of it is played. */
export type CutPlan = ScenePlan & { pieces?: readonly Piece[] };

/** The engine's plan with the cuts in it: what the film is added up from, everywhere. */
export function cutPlan(engine: Pick<DrawEngine, "scenePlan" | "sceneMixes">): CutPlan[] {
  const mixes = readMixes(engine);
  return engine.scenePlan().map((scene) => {
    const pieces = mixes.get(scene.frameId)?.pieces ?? [];
    return pieces.length > 0 ? { ...scene, pieces } : scene;
  });
}

/** The scenes of a film as they are laid out (`lay.ts`): each at its place, with its words,
 *  its voice and its mix. */
export function mixScenes(
  plan: readonly CutPlan[],
  places: readonly ScenePlace[],
  mixes: Mixes,
  noteOf: (frameId: string) => string,
  envOf: (frameId: string) => string | undefined,
): MixScene[] {
  const byId = new Map(plan.map((scene) => [scene.frameId, scene]));
  return places.map(({ frameId, startMs, lengthMs }) => {
    const voice = byId.get(frameId)?.voice;
    return {
      frameId,
      startMs,
      lengthMs,
      note: noteOf(frameId),
      voice: voice
        ? { env: envOf(frameId), fromMs: voice.fromMs, toMs: voice.toMs, gain: voice.gain }
        : null,
      mix: mixes.get(frameId) ?? NO_MIX,
    };
  });
}
