/**
 * A picture of the film, finished: what the engine painted, the effects over it, and the
 * words (`lay.ts`). One function for the preview and for the export, so that the one is the
 * other.
 *
 * The engine owns the drawing and everything in it. This is laid over its picture once it
 * is painted, as glass is over a print: nothing here knows what is drawn, and nothing here
 * is on the board.
 *
 * Plain canvas calls that every browser here has: `filter` is not one of them (Safari had
 * none until lately), so the blur is the picture made small and drawn large again.
 */

import type { CaptionLine } from "./captions.ts";
import { lookAt, type Look } from "./effects.ts";
import type { LaidFilm, PlacedLine } from "./lay.ts";
import type { Captions } from "./mix.ts";
import { noiseFrom } from "./synth.ts";

export interface Size {
  width: number;
  height: number;
}

type Context = CanvasRenderingContext2D;
type MakeCanvas = (
  width: number,
  height: number,
) => { canvas: HTMLCanvasElement; context: Context };

/** The faces the words are written in: the board's own, asked for before a film begins. */
export const CAPTION_FACES = ['400 40px "Lilita One"', '800 40px "Nunito"', '400 40px "Cascadia"'];

const GRAIN = 192;
const ACCENT = "#ffd43b";

export class FilmPainter {
  private small: ReturnType<MakeCanvas> | null = null;
  private grain: HTMLCanvasElement | null = null;

  constructor(private readonly make: MakeCanvas) {}

  /** `picture`, `ms` of the film, as it is in the film. */
  paint(
    context: Context,
    picture: CanvasImageSource,
    size: Size,
    film: LaidFilm,
    ms: number,
  ): void {
    const look = lookAt(film.clips, ms);
    this.lay(context, picture, size, look, ms);
    const line = film.lines.find((each) => ms >= each.fromMs && ms < each.toMs);
    if (line) writeLine(context, size, film.captions, line, ms);
  }

  private lay(
    context: Context,
    picture: CanvasImageSource,
    size: Size,
    look: Look,
    ms: number,
  ): void {
    const { width, height } = size;
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.globalAlpha = 1;
    context.globalCompositeOperation = "source-over";
    context.imageSmoothingEnabled = true;
    const wide = width * look.scale;
    const high = height * look.scale;
    const x = (width - wide) / 2 + look.dx * width;
    const y = (height - high) / 2 + look.dy * height;
    const from = look.blur > 0.02 ? this.blurred(picture, size, look.blur) : picture;
    context.drawImage(from, x, y, wide, high);

    const over = (
      style: string | CanvasGradient,
      alpha: number,
      how: GlobalCompositeOperation,
    ): void => {
      if (alpha <= 0) return;
      context.globalAlpha = alpha;
      context.globalCompositeOperation = how;
      context.fillStyle = style;
      context.fillRect(0, 0, width, height);
    };
    over("#808080", look.mono, "saturation");
    over("#ffd9a0", look.warm * 0.55, "multiply");
    over("#a9cdff", look.cold * 0.6, "multiply");
    if (look.vignette > 0) {
      const far = Math.hypot(width, height) / 2;
      const shade = context.createRadialGradient(
        width / 2,
        height / 2,
        far * 0.45,
        width / 2,
        height / 2,
        far,
      );
      shade.addColorStop(0, "rgba(0, 0, 0, 0)");
      shade.addColorStop(1, "rgba(0, 0, 0, 0.75)");
      over(shade, look.vignette, "source-over");
    }
    if (look.grain > 0) this.grainOver(context, size, look.grain, ms);
    over("#ffffff", look.white, "source-over");
    if (look.letterbox > 0) {
      context.globalAlpha = 1;
      context.globalCompositeOperation = "source-over";
      context.fillStyle = "#000000";
      const bar = Math.round(height * 0.115 * look.letterbox);
      context.fillRect(0, 0, width, bar);
      context.fillRect(0, height - bar, width, bar);
    }
    over("#000000", look.black, "source-over");
    context.globalAlpha = 1;
    context.globalCompositeOperation = "source-over";
  }

  /** The picture made small and large again, twice over: soft, without a filter. */
  private blurred(
    picture: CanvasImageSource,
    { width, height }: Size,
    much: number,
  ): HTMLCanvasElement {
    const down = 1 + 15 * much;
    const [w, h] = [Math.max(2, Math.round(width / down)), Math.max(2, Math.round(height / down))];
    this.small ??= this.make(2, 2);
    const { canvas, context } = this.small;
    if (canvas.width !== w || canvas.height !== h) Object.assign(canvas, { width: w, height: h });
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.drawImage(picture, 0, 0, w, h);
    return canvas;
  }

  /** Film grain: one tile of noise, laid somewhere else twelve times a second. */
  private grainOver(context: Context, { width, height }: Size, much: number, ms: number): void {
    if (!this.grain) {
      const tile = this.make(GRAIN, GRAIN);
      const image = tile.context.createImageData(GRAIN, GRAIN);
      const noise = noiseFrom(127);
      for (let at = 0; at < image.data.length; at += 4) {
        const shade = noise() > 0 ? 255 : 0;
        image.data.set([shade, shade, shade, Math.round(Math.abs(noise()) * 90)], at);
      }
      tile.context.putImageData(image, 0, 0);
      this.grain = tile.canvas;
    }
    const place = noiseFrom(Math.floor(ms / 83) + 11);
    const big = GRAIN * Math.max(1, height / 720);
    const x = -Math.abs(place()) * big;
    const y = -Math.abs(place()) * big;
    context.globalAlpha = much;
    context.globalCompositeOperation = "source-over";
    for (let top = y; top < height; top += big) {
      for (let left = x; left < width; left += big)
        context.drawImage(this.grain, left, top, big, big);
    }
  }
}

/** The words of a line as they are at a moment, in rows no wider than the picture allows. */
function rowsOf<Each extends { wide: number }>(
  words: readonly Each[],
  space: number,
  most: number,
): Each[][] {
  const rows: Each[][] = [[]];
  let wide = 0;
  for (const word of words) {
    const row = rows.at(-1)!;
    const next = wide + (row.length > 0 ? space : 0) + word.wide;
    if (row.length > 0 && next > most) {
      rows.push([word]);
      wide = word.wide;
    } else {
      row.push(word);
      wide = next;
    }
  }
  return rows;
}

/** At the pop look, the words on screen together: one being said, and its neighbours. */
function popped(line: CaptionLine, ms: number): CaptionLine {
  const groups: CaptionLine["words"][] = [];
  for (const word of line.words) {
    const last = groups.at(-1);
    const letters = last?.reduce((sum, each) => sum + each.text.length, 0) ?? 99;
    if (last && last.length < 3 && letters + word.text.length <= 13) last.push(word);
    else groups.push([word]);
  }
  const begun = groups.filter((group) => group[0]!.fromMs <= ms).length;
  const words = groups[Math.max(0, begun - 1)]!;
  return { words, fromMs: words[0]!.fromMs, toMs: words.at(-1)!.toMs };
}

const FACE = {
  karaoke: '"Lilita One"',
  pop: '"Lilita One"',
  clean: '"Nunito"',
  typed: '"Cascadia"',
};
const WEIGHT = { karaoke: 400, pop: 400, clean: 800, typed: 400 };
const SCALE = { karaoke: 1, pop: 1.55, clean: 0.84, typed: 0.74 };

function writeLine(
  context: Context,
  { width, height }: Size,
  said: Captions,
  whole: PlacedLine,
  ms: number,
): void {
  const { look } = said;
  if (look === "none") return;
  const line = look === "pop" ? popped(whole, ms) : whole;
  // By the shorter side, so that a tall film's words are as large to a phone as a wide one's.
  const short = Math.min(width, height);
  const px = Math.round(short * 0.072 * SCALE[look] * (said.size / 100));
  context.save();
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.font = `${WEIGHT[look]} ${px}px ${FACE[look]}, system-ui, sans-serif`;
  context.textBaseline = "alphabetic";
  context.textAlign = "left";
  context.lineJoin = "round";
  const space = context.measureText(" ").width;
  const words = line.words.map((word) => ({ ...word, wide: context.measureText(word.text).width }));
  const rows = rowsOf(words, space, width * 0.86);
  const step = px * 1.22;
  const tall = rows.length * step;
  const place = whole.here ?? said.place;
  const middle =
    place === "top"
      ? height * 0.1 + tall / 2
      : place === "middle"
        ? height / 2
        : height * 0.91 - tall / 2;

  if (look === "typed") {
    const widest = Math.max(
      ...rows.map((row) => row.reduce((sum, word) => sum + word.wide + space, -space)),
    );
    const pad = px * 0.5;
    context.fillStyle = "#fffdf6";
    context.strokeStyle = "rgba(0, 0, 0, 0.18)";
    context.lineWidth = Math.max(1, px * 0.04);
    context.beginPath();
    context.rect(
      width / 2 - widest / 2 - pad,
      middle - tall / 2 - pad * 0.5,
      widest + pad * 2,
      tall + pad,
    );
    context.fill();
    context.stroke();
  }
  if (look === "pop") {
    // It lands: a little too large, and back, in a tenth of a second or so.
    const since = Math.max(0, ms - line.fromMs);
    const size = 1 + 0.22 * Math.exp(-since / 55) - 0.25 * Math.exp(-since / 22);
    context.translate(width / 2, middle);
    context.scale(size, size);
    context.translate(-width / 2, -middle);
  }

  const edge = (text: string, x: number, y: number, wide: number): void => {
    context.strokeStyle = "rgba(20, 20, 24, 0.95)";
    context.lineWidth = wide;
    context.strokeText(text, x, y);
  };
  rows.forEach((row, index) => {
    const wide = row.reduce((sum, word) => sum + word.wide + space, -space);
    let x = (width - wide) / 2;
    const y = middle - tall / 2 + index * step + px * 0.98;
    for (const word of row) {
      const now = ms >= word.fromMs && ms < word.toMs;
      const told = ms >= word.fromMs;
      if (look === "typed") {
        // A letter at a time, as long as the word takes to say.
        const share = Math.min(
          1,
          Math.max(0, (ms - word.fromMs) / Math.max(1, (word.toMs - word.fromMs) * 0.8)),
        );
        context.fillStyle = "#1f2937";
        context.fillText(word.text.slice(0, Math.ceil(word.text.length * share)), x, y);
      } else {
        edge(word.text, x, y, px * (look === "clean" ? 0.16 : 0.24));
        context.fillStyle =
          (look === "karaoke" && now) || (look === "pop" && now) ? ACCENT : "#ffffff";
        if (look === "karaoke" && !told) context.globalAlpha = 0.72;
        context.fillText(word.text, x, y);
        context.globalAlpha = 1;
      }
      x += word.wide + space;
    }
  });
  context.restore();
}

/** A canvas of the page's, for the two that are kept off it. */
export const offscreen: MakeCanvas = (width, height) => {
  const canvas = Object.assign(document.createElement("canvas"), { width, height });
  const context = canvas.getContext("2d");
  if (!context) throw new Error("this browser gave no canvas to paint on");
  return { canvas, context };
};
