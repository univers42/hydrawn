/**
 * Cutting a scene: the pieces of it that are played, and how fast.
 *
 * A scene is drawn once and has one clock of its own. What is cut is **when that clock is
 * looked at**: a list of pieces, each from one moment of the scene to another, played one
 * after the other. So a cut takes nothing away from the drawing — the piece left out is
 * still there, and comes back with an undo or with "All of it" — and the engine is asked for
 * a moment of the scene as it always was (`engine.filmScene`, `engine.setPlayback`).
 *
 * **The voice is not cut.** It is laid at the scene's first moment and heard for as long as
 * the scene lasts, as the sound under an edited picture is: a picture is cut to the words and not the words to
 * the picture. To take words away, the voice has its own two ends (`sound/voiceSession.ts`).
 *
 * Pure. No oracle: Excalidraw makes no film.
 */

/** A piece of a scene: from one moment of it to another, `speed` times as fast. */
export interface Piece {
  from: number;
  to: number;
  speed: number;
}

/** As much of a scene as its length and its moments need. */
export interface CutScene {
  drawMs: number;
  holdMs: number;
  /** What of it is played; absent is all of it, as drawn. */
  pieces?: readonly Piece[];
}

/** A piece is no shorter than three pictures of a usual film: less is a flicker. */
export const LEAST_PIECE_MS = 100;
export const SPEEDS = [0.5, 0.75, 1, 1.5, 2, 3] as const;
const SLOWEST = 0.25;
const FASTEST = 4;
/** More than this in one scene is a stray script, not an edit. */
export const MOST_PIECES = 60;

/** How long the scene is as it was drawn, nothing cut. */
export const wholeMs = (scene: CutScene): number => scene.drawMs + scene.holdMs;

const pieceMs = (piece: Piece): number => (piece.to - piece.from) / piece.speed;

/** `pieces` inside a scene of `whole` ms: in order of play, none empty, none past its end. */
export function keptPieces(pieces: readonly Piece[], whole: number): Piece[] {
  return pieces.slice(0, MOST_PIECES).flatMap(({ from, to, speed }) => {
    if (![from, to, speed].every(Number.isFinite)) return [];
    const start = Math.max(0, from);
    const end = Math.min(whole, to);
    if (end - start < 1) return [];
    return [{ from: start, to: end, speed: Math.min(FASTEST, Math.max(SLOWEST, speed)) }];
  });
}

/** What is played of a scene: its pieces, or the whole of it as one. */
export function playedPieces(scene: CutScene): Piece[] {
  const whole = wholeMs(scene);
  const kept = scene.pieces ? keptPieces(scene.pieces, whole) : [];
  return kept.length > 0 ? kept : [{ from: 0, to: whole, speed: 1 }];
}

/** How long the scene is on screen. */
export function sceneMs(scene: CutScene): number {
  if (!scene.pieces) return wholeMs(scene);
  return playedPieces(scene).reduce((sum, piece) => sum + pieceMs(piece), 0);
}

/** The moment of the drawing that is shown `tMs` after the scene began. */
export function drawnAt(scene: CutScene, tMs: number): number {
  if (!scene.pieces) return tMs;
  let left = Math.max(0, tMs);
  const pieces = playedPieces(scene);
  for (const piece of pieces) {
    const long = pieceMs(piece);
    if (left < long) return piece.from + left * piece.speed;
    left -= long;
  }
  return pieces.at(-1)!.to;
}

/** How long after the scene began its drawing is done, and its hold begins. */
export function heldFrom(scene: CutScene): number {
  if (!scene.pieces) return scene.drawMs;
  const on = placedPieces(scene).find((piece) => piece.to > scene.drawMs);
  return on ? on.atMs + Math.max(0, scene.drawMs - on.from) / on.speed : sceneMs(scene);
}

/** Where a piece is in the scene as it is played. */
export interface PlacedPiece extends Piece {
  index: number;
  atMs: number;
  lengthMs: number;
}

export function placedPieces(scene: CutScene): PlacedPiece[] {
  let atMs = 0;
  return playedPieces(scene).map((piece, index) => {
    const placed = { ...piece, index, atMs, lengthMs: pieceMs(piece) };
    atMs += placed.lengthMs;
    return placed;
  });
}

/**
 * The scene cut in two at `tMs` of it as played; `null` where a piece would be too short to
 * be one.
 */
export function cutAt(scene: CutScene, tMs: number): Piece[] | null {
  const pieces = placedPieces(scene);
  const at = pieces.find((piece) => tMs > piece.atMs && tMs < piece.atMs + piece.lengthMs);
  if (!at || pieces.length >= MOST_PIECES) return null;
  const before = tMs - at.atMs;
  if (before < LEAST_PIECE_MS || at.lengthMs - before < LEAST_PIECE_MS) return null;
  const moment = Math.round(at.from + before * at.speed);
  return playedPieces(scene).flatMap((piece, index) =>
    index === at.index
      ? [
          { ...piece, to: moment },
          { ...piece, from: moment },
        ]
      : [piece],
  );
}

/** The scene without piece `index`; `null` for the only one there is. */
export function withoutPiece(scene: CutScene, index: number): Piece[] | null {
  const pieces = playedPieces(scene);
  if (pieces.length < 2 || !pieces[index]) return null;
  return pieces.filter((_, at) => at !== index);
}

/** Piece `index` played `speed` times as fast. */
export function atSpeed(scene: CutScene, index: number, speed: number): Piece[] {
  return playedPieces(scene).map((piece, at) => (at === index ? { ...piece, speed } : piece));
}

/** The scene made to last `askedMs` by where its last piece ends: as long as there is of it. */
export function endedAt(scene: CutScene, askedMs: number): Piece[] {
  const pieces = placedPieces(scene);
  const last = pieces.filter((piece) => piece.atMs < askedMs - 1).at(-1) ?? pieces[0]!;
  const asked = Math.max(LEAST_PIECE_MS, askedMs - last.atMs) * last.speed;
  const to = Math.min(wholeMs(scene), Math.round(last.from + asked));
  return playedPieces(scene)
    .slice(0, last.index + 1)
    .map((piece, at) => (at === last.index ? { ...piece, to } : piece));
}

/** Whether `pieces` are the whole scene, just as it was drawn: nothing to keep. */
export function isWhole(pieces: readonly Piece[], whole: number): boolean {
  const [only] = pieces;
  if (!only) return true;
  // Cut and not parted: pieces that follow one another at the speed drawn are still cuts,
  // which she may be about to take one of away.
  return pieces.length === 1 && only.from <= 0 && only.to >= whole - 1 && only.speed === 1;
}
