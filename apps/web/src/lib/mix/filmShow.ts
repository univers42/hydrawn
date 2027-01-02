/**
 * One moment of the film on a canvas, whole: the engine's picture of it, and what the mix
 * lays over that. The preview's; the export steps through the same calls a picture at a
 * time (`export/boardExport.ts`).
 */

import type { PlayerScene } from "../draw-chrome/scenePlayer.ts";
import { easeInOutCubic } from "../draw-chrome/camera.ts";
import type { FilmEngine } from "../export/boardExport.ts";
import { filmFitOf, filmFlights, type ScenePlace } from "../export/videoExport.ts";
import type { LaidFilm } from "./lay.ts";
import type { FilmPainter, Size } from "./paint.ts";
import { drawnAt } from "./pieces.ts";

/** Where in the film `ms` is: in a scene, or on the way to one. */
export function placeAt(
  places: readonly ScenePlace[],
  ms: number,
): { index: number; intoMs: number; way: number | null } {
  let index = 0;
  places.forEach(({ startMs, flyMs }, at) => {
    if (startMs - flyMs <= ms) index = at;
  });
  const { startMs = 0, flyMs = 0, lengthMs = 0 } = places[index] ?? {};
  if (ms < startMs && flyMs > 0) {
    return { index, intoMs: 0, way: Math.max(0, (ms - (startMs - flyMs)) / flyMs) };
  }
  return { index, intoMs: Math.min(lengthMs, Math.max(0, ms - startMs)), way: null };
}

export class FilmShow {
  private readonly wayTo: ReturnType<typeof filmFlights>;

  constructor(
    private readonly engine: FilmEngine,
    private readonly scenes: readonly PlayerScene[],
    private readonly places: readonly ScenePlace[],
    private readonly size: Size,
    readonly film: LaidFilm,
    private readonly painter: FilmPainter,
  ) {
    const fits = scenes.map((scene) => filmFitOf(engine, scene.frameId, size));
    this.wayTo = filmFlights((index) => fits[index]!, size);
  }

  ready(ms: number): boolean {
    const scene = this.scenes[placeAt(this.places, ms).index];
    return !scene || this.engine.sceneReady(scene.frameId);
  }

  /** Paints `ms` of the film on `to`, over the board's canvas `board`. */
  paint(ms: number, board: HTMLCanvasElement, to: CanvasRenderingContext2D): void {
    const { index, intoMs, way } = placeAt(this.places, ms);
    const scene = this.scenes[index];
    if (!scene) return;
    if (way !== null && index > 0) {
      const at = easeInOutCubic(way);
      const from = this.scenes[index - 1]!.frameId;
      this.engine.filmFlight(from, scene.frameId, at, this.wayTo(index).at(at), ms);
    } else {
      this.engine.filmScene(scene.frameId, drawnAt(scene, intoMs), ms);
    }
    this.engine.paintFilm();
    this.painter.paint(to, board, this.size, this.film, ms);
  }
}
