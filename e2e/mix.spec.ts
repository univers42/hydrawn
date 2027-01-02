import { readFile } from "node:fs/promises";
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";
import { openBoard, type SceneElement } from "./board.ts";
import { colourFilm, downloadFilm, openDownload, pickFilm, played } from "./film.ts";
import { CLICKS, tonesIn } from "./voice.ts";

/**
 * The timeline's tracks (`docs/reference/mix.md`): effects, sounds, music, cuts and captions
 * laid over the scenes, the film shown over the board, and the file that comes of it.
 *
 * What is laid is read off the board, as it is stored; what is made is read off the file —
 * its length, its pictures as they were handed to the encoder, and its sound, decoded.
 * No oracle: Excalidraw makes no film.
 */

const band = (page: Page): Locator => page.getByRole("region", { name: "Timeline" });
const tool = (page: Page, name: string): Locator =>
  band(page).getByRole("button", { name, exact: true });
const lane = (page: Page, name: string): Locator =>
  band(page).getByRole("group", { name, exact: true });
const clip = (page: Page, name: string): Locator =>
  band(page).getByRole("button", { name: new RegExp(`^${name}, at `) });
const monitor = (page: Page): Locator =>
  page.getByRole("region", { name: "The film, as it will be downloaded" });
const undo = (page: Page): Promise<void> => page.evaluate(() => window.__drawEngine!.undo());

interface StoredMix {
  clips?: { l: string; k: string; t: number; d: number; a?: number }[];
  cuts?: number[][];
  captions?: { look: string; place: string; size: number };
  here?: string;
}
/** What is kept on each scene, in the order they are played. */
const mixes = (page: Page): Promise<StoredMix[]> =>
  page.evaluate(() => {
    const engine = window.__drawEngine as unknown as {
      sceneMixes(): { frameId: string; mix?: string }[];
      scenePlan(): { frameId: string }[];
    };
    const kept = new Map(engine.sceneMixes().map(({ frameId, mix }) => [frameId, mix]));
    return engine.scenePlan().map(({ frameId }) => JSON.parse(kept.get(frameId) ?? "{}"));
  });

/** Two scenes of two seconds, read aloud by the click track, and a third nobody reads. */
function film(): SceneElement[] {
  const notes = ["The boat waits for the wind.", "Then the wind comes.", ""];
  const scenes = [{ holdMs: 2000, voiced: true }, { holdMs: 2000, voiced: true }, { holdMs: 2000 }];
  return colourFilm(scenes).map((element) => {
    const { scene, id } = element as { scene?: object; id: string };
    return scene
      ? ({ ...element, scene: { ...scene, note: notes[Number(id.at(-1))] } } as SceneElement)
      : element;
  });
}

async function openTracks(page: Page) {
  const board = await openBoard(page, "film", { scene: film() });
  await page.getByRole("button", { name: /^Show the timeline/ }).click();
  await expect(lane(page, "Music")).toBeVisible();
  return board;
}

async function lay(page: Page, menu: "Effect" | "Sound" | "Music", kind: string): Promise<void> {
  await tool(page, menu).click();
  await page.locator(`[data-add="${kind}"]`).click();
  await page.keyboard.press("Escape");
}

async function caption(page: Page, look: string): Promise<void> {
  await tool(page, "Captions").click();
  await page.locator(`[data-look="${look}"]`).click();
  await page.keyboard.press("Escape");
}

/** Puts the mark at `ms` of the film, by the ruler. */
async function look(page: Page, ms: number): Promise<void> {
  const box = (await band(page).locator(".ruler").boundingBox())!;
  const first = (await band(page)
    .getByRole("button", { name: /^Scene 1: / })
    .boundingBox())!;
  const [scene] = await page.evaluate(() => window.__drawEngine!.scenePlan());
  const x = first.x + (ms * first.width) / (scene!.holdMs + scene!.drawMs);
  await page.mouse.click(x, box.y + box.height / 2);
}

const middle = async (locator: Locator) => {
  const { x, y, width, height } = (await locator.boundingBox())!;
  return { x: x + width / 2, y: y + height / 2, width };
};

test("effects stack at the mark, each clip is one step of undo, and a cut film's clips go along", async ({
  page,
}) => {
  await openTracks(page);
  await expect(lane(page, "Captions"), "no words until they are asked for").toHaveCount(0);
  await lay(page, "Effect", "zoomIn");
  await lay(page, "Effect", "vignette");
  await lay(page, "Sound", "pop");
  const [zoom, edges] = [clip(page, "Slow zoom in"), clip(page, "Dark edges")];
  expect((await middle(edges)).y - (await middle(zoom)).y, "a row each").toBeGreaterThan(10);
  expect((await mixes(page))[0]!.clips!.map(({ k }) => k).sort()).toEqual([
    "pop",
    "vignette",
    "zoomIn",
  ]);
  await undo(page);
  await expect(clip(page, "Pop")).toHaveCount(0);
  await undo(page);
  await expect(edges).toHaveCount(0);
  await expect(zoom).toBeVisible();
});

test("a clip dragged into another scene is that scene's, drawn to the seam, in one step", async ({
  page,
}) => {
  await openTracks(page);
  await lay(page, "Sound", "ding");
  const from = await middle(clip(page, "Ding"));
  const second = (await band(page)
    .getByRole("button", { name: /^Scene 2: / })
    .boundingBox())!;
  const first = (await band(page)
    .getByRole("button", { name: /^Scene 1: / })
    .boundingBox())!;
  // Let go a few pixels past the seam: it begins on it.
  const to = from.x + (second.x - first.x) + 4;
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to) / 2, from.y, { steps: 4 });
  expect((await mixes(page))[0]!.clips, "nothing is written while it is held").toHaveLength(1);
  await page.mouse.move(to, from.y, { steps: 4 });
  await page.mouse.up();
  await expect
    .poll(async () => (await mixes(page)).map(({ clips }) => clips?.[0]?.t))
    .toEqual([undefined, 0, undefined]);
  await undo(page);
  await expect.poll(async () => (await mixes(page))[0]!.clips?.[0]?.t).toBe(0);
});

test("the keys move a clip, make it longer and take it away", async ({ page }) => {
  await openTracks(page);
  await lay(page, "Music", "calm");
  const music = clip(page, "Calm");
  await music.focus();
  const [was] = (await mixes(page))[0]!.clips!;
  await page.keyboard.press("Shift+ArrowRight");
  await expect.poll(async () => (await mixes(page))[0]!.clips![0]!.t).toBe(1000);
  await expect(music, "the focus goes with it").toBeFocused();
  await page.keyboard.press("Alt+ArrowLeft");
  await expect.poll(async () => (await mixes(page))[0]!.clips![0]!.d).toBeLessThan(was!.d);
  await page.keyboard.press("Delete");
  await expect(music).toHaveCount(0);
  expect(await mixes(page)).toEqual([{}, {}, {}]);
});

test("a clip the keys take into the next scene keeps the focus, and goes on", async ({ page }) => {
  await openTracks(page);
  await lay(page, "Sound", "ding");
  await clip(page, "Ding").focus();
  await page.keyboard.press("Shift+ArrowRight");
  await page.keyboard.press("Shift+ArrowRight");
  await expect
    .poll(async () => (await mixes(page)).map(({ clips }) => clips?.[0]?.t))
    .toEqual([undefined, 0, undefined]);
  await expect(clip(page, "Ding"), "another button, and the focus is on it").toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect.poll(async () => (await mixes(page))[1]!.clips?.[0]?.t).toBe(100);
});

test("a cut scene played by itself shows what is left of it, with the timeline never opened", async ({
  page,
}) => {
  const [first, ...rest] = film();
  const { scene } = first as { scene: object };
  const mix = JSON.stringify({ v: 1, cuts: [[1200, 2000]] });
  const cut = { ...first, scene: { ...scene, mix } } as SceneElement;
  const board = await openBoard(page, "film", { scene: [cut, ...rest] });
  await page.evaluate(() => {
    const engine = window.__drawEngine!;
    const seen: number[] = [];
    Object.assign(window, { __moments: seen });
    const show = engine.setPlayback.bind(engine);
    engine.setPlayback = (...given: Parameters<typeof show>) => {
      seen.push(given[1]);
      return show(...given);
    };
  });
  const moments = () =>
    page.evaluate(() => (window as unknown as { __moments: number[] }).__moments.slice());
  await board.canvas.focus();
  await page.keyboard.press("Alt+p");
  await expect.poll(async () => (await moments()).at(-1) ?? 0).toBeGreaterThan(1900);
  expect(Math.min(...(await moments())), "never what was cut away").toBeGreaterThanOrEqual(1200);
});

test("watched over everything, the film's controls leave with the pointer and come back", async ({
  page,
}) => {
  await openTracks(page);
  // A film with something laid on it is the one shown this way.
  await lay(page, "Effect", "vignette");
  await page.keyboard.press("Control+/");
  await page.getByRole("combobox", { name: "Command palette" }).fill("Play the video");
  await page.keyboard.press("Enter");
  await expect(monitor(page)).toBeVisible();
  await expect(monitor(page)).toHaveClass(/quiet/, { timeout: 5000 });
  await page.mouse.move(500, 400);
  await page.mouse.move(520, 410);
  await expect(monitor(page)).not.toHaveClass(/quiet/);
});

test("a scene is cut, a part left out and another played twice as fast, and comes back whole", async ({
  page,
}) => {
  await openTracks(page);
  const time = band(page).locator(".time");
  await expect(time).toHaveText(/ 0:06/);
  await look(page, 500);
  await tool(page, "Cut").click();
  await look(page, 1500);
  await tool(page, "Cut").click();
  await expect.poll(async () => (await mixes(page))[0]!.cuts).toHaveLength(3);
  await expect(time, "a cut alone takes nothing away").toHaveText(/ 0:06/);
  await look(page, 1000);
  await tool(page, "Leave this part out").click();
  await expect(time).toHaveText(/ 0:05/);
  await band(page).getByRole("combobox", { name: "Speed" }).selectOption("2");
  await expect
    .poll(async () => (await mixes(page))[0]!.cuts!.map(([, , speed]) => speed ?? 1))
    .toContain(2);
  // The drawing is as it was: what is cut is when it is looked at.
  const [plan] = await page.evaluate(() => window.__drawEngine!.scenePlan());
  expect(plan!.drawMs + plan!.holdMs).toBe(2000);
  await tool(page, "All of the scene again").click();
  await expect(time).toHaveText(/ 0:06/);
  expect((await mixes(page))[0]).toEqual({});
});

test("captions are written on the whole film, moved in one scene, and saved as subtitles", async ({
  page,
}) => {
  await openTracks(page);
  await caption(page, "karaoke");
  const kept = { look: "karaoke", place: "bottom", size: 100 };
  expect((await mixes(page)).map(({ captions }) => captions)).toEqual([kept, kept, kept]);
  const lines = lane(page, "Captions").locator(".line");
  const said = (await lines.allTextContents()).join(" ");
  expect(said).toContain("The boat waits");
  expect(said).toContain("Then the wind comes.");

  await tool(page, "Captions").click();
  const here = page.getByRole("group", { name: "In scene 1 only" });
  await here.getByRole("button", { name: "Hidden" }).click();
  await expect
    .poll(async () => (await mixes(page)).map(({ here }) => here))
    .toEqual(["none", undefined, undefined]);
  expect((await lines.allTextContents()).join(" ")).not.toContain("boat");

  const saving = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download the subtitles (.srt)" }).click();
  const file = (await readFile(await (await saving).path())).toString("utf8");
  expect(file, "hidden is from the picture: it is said all the same").toContain("The boat waits");
  expect(file).toMatch(/^1\r?\n00:00:00,\d{3} --> 00:00:0\d,\d{3}\r?\n/);
});

test("the film is shown over the board's bars and under the timeline, and writes nothing", async ({
  page,
}) => {
  await openTracks(page);
  await lay(page, "Effect", "fadeIn");
  await caption(page, "clean");
  const before = await page.evaluate(() => window.__drawEngine!.exportJson());
  await tool(page, "Play the film here").click();
  await expect(monitor(page)).toBeVisible();
  await expect(tool(page, "Pause")).toBeVisible();

  // Over the toolbar, which is of no use on a film; under the timeline, which is.
  const on = (x: number, y: number) =>
    page.evaluate(
      ([x, y]) => document.elementFromPoint(x!, y!)?.closest("section")?.getAttribute("aria-label"),
      [x, y],
    );
  expect(await on(640, 30)).toBe("The film, as it will be downloaded");
  const timeline = (await band(page).boundingBox())!;
  expect(await on(timeline.x + 200, timeline.y + 12)).toBe("Timeline");

  await monitor(page).focus();
  await page.keyboard.press("Space");
  await expect(tool(page, "Play the film here")).toBeVisible();
  await page.keyboard.press("Home");
  await expect(band(page).locator(".time")).toHaveText(/^0:00\.0 /);
  await page.keyboard.press("Escape");
  await expect(monitor(page)).toHaveCount(0);
  await expect(band(page), "the timeline stays").toBeVisible();
  expect(await page.evaluate(() => window.__drawEngine!.exportJson())).toBe(before);
});

/** The colour in the middle of each picture a film of `width` by `height` is made of. */
async function watchFilm(page: Page, width: number, height: number): Promise<void> {
  await page.evaluate(
    ([width, height]) => {
      const seen: { ms: number; middle: number[]; low: number }[] = [];
      Object.assign(window, { __film: seen });
      const small = new OffscreenCanvas(64, 36).getContext("2d", { willReadFrequently: true })!;
      const Real = window.VideoFrame;
      window.VideoFrame = class extends Real {
        constructor(source: CanvasImageSource, init?: VideoFrameInit) {
          super(source as HTMLCanvasElement, init);
          const canvas = source as HTMLCanvasElement;
          if (canvas.width !== width || canvas.height !== height) return;
          small.drawImage(canvas, 0, 0, 64, 36);
          const { data } = small.getImageData(0, 0, 64, 36);
          const at = (x: number, y: number) => [...data.subarray((y * 64 + x) * 4).slice(0, 3)];
          // How many of the pixels of the lower third are not its scene's colour: the words.
          const paper = at(2, 30).join();
          let low = 0;
          for (let y = 26; y < 36; y++) {
            for (let x = 0; x < 64; x++) if (at(x, y).join() !== paper) low++;
          }
          seen.push({ ms: (init?.timestamp ?? 0) / 1000, middle: at(32, 12), low });
        }
      } as typeof VideoFrame;
    },
    [width, height],
  );
}

test("the whole way: a composed film is downloaded with its cuts, its fade, its words, its voices and its sounds", async ({
  page,
}) => {
  await openTracks(page);
  // The first scene loses its second half: 1 s, then 2 s, then 2 s.
  await look(page, 1000);
  await tool(page, "Cut").click();
  await look(page, 1500);
  await tool(page, "Leave this part out").click();
  await expect(band(page).locator(".time")).toHaveText(/ 0:05/);
  await caption(page, "clean");
  // In the third scene, which nobody reads: a sound, and a fade to black at its end.
  await page.evaluate(() => {
    const engine = window.__drawEngine as unknown as {
      setSceneMixes(mixes: [string, string][]): boolean;
      sceneMixes(): { frameId: string; mix?: string }[];
    };
    const third = engine.sceneMixes().find(({ frameId }) => frameId === "scene-2")!;
    const clips = [
      { i: "a", l: "sfx", k: "ding", t: 500, d: 900 },
      { i: "b", l: "fx", k: "fadeOut", t: 1000, d: 1000 },
    ];
    engine.setSceneMixes([["scene-2", JSON.stringify({ ...JSON.parse(third.mix!), clips })]]);
  });
  await expect(clip(page, "Fade out")).toBeVisible();

  await watchFilm(page, 1280, 720);
  await openDownload(page);
  await pickFilm(page, { Size: "720", "Pictures a second": "30", Format: "WebM" });
  const { bytes } = await downloadFilm(page);

  const file = await played(page, bytes, "video/webm");
  expect([file.width, file.height]).toEqual([1280, 720]);
  expect(file.duration).toBeCloseTo(5, 1);

  const pictures = await page.evaluate(
    () => (window as unknown as { __film: { ms: number; middle: number[]; low: number }[] }).__film,
  );
  const at = (ms: number) => pictures.find((each) => each.ms >= ms - 1)!;
  const near = (middle: number[], colour: string) =>
    [1, 3, 5].every(
      (from, i) => Math.abs(middle[i]! - parseInt(colour.slice(from, from + 2), 16)) < 12,
    );
  expect(near(at(950).middle, "#e03131"), "red for a second").toBe(true);
  expect(near(at(1050).middle, "#2f9e44"), "then green: half of the red was cut").toBe(true);
  expect(near(at(3100).middle, "#1971c2"), "then blue").toBe(true);
  expect(
    at(4950).middle.every((value) => value < 24),
    "and it ends black",
  ).toBe(true);
  expect(at(1500).low, "words on what is said").toBeGreaterThan(20);
  expect(at(3500).low, "and none where nobody speaks").toBe(0);

  const sound = await page.evaluate(async (base64) => {
    const raw = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
    const context = new OfflineAudioContext(1, 1, 48_000);
    const buffer = await context.decodeAudioData(raw.buffer);
    return { samples: [...buffer.getChannelData(0)], sampleRate: buffer.sampleRate };
  }, bytes.toString("base64"));
  const tones = tonesIn(sound.samples, sound.sampleRate);
  // The second scene's voice from its first moment: the click track, on the film's clock.
  for (const tone of CLICKS.atMs) {
    const expected = 1000 + tone;
    expect(
      Math.min(...tones.map((heard) => Math.abs(heard - expected))),
      `a click at ${expected} ms, of ${tones.map(Math.round).join()}`,
    ).toBeLessThan(25);
  }
  const loud = (fromMs: number, toMs: number) =>
    Math.max(
      ...sound.samples
        .slice((fromMs * sound.sampleRate) / 1000, (toMs * sound.sampleRate) / 1000)
        .map(Math.abs),
    );
  expect(loud(3100, 3450), "silence before the bell").toBeLessThan(0.01);
  expect(loud(3500, 3700), "and the bell").toBeGreaterThan(0.05);
});
