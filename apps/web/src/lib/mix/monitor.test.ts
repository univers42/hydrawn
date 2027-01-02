import { describe, expect, it, vi } from "vitest";
import { Monitor, type MonitorState } from "./monitor.ts";

/** A page with a clock that is moved by hand, and a loudspeaker that may have its own. */
function page({ lengthMs = 3000, speaks = false } = {}) {
  let now = 0;
  let waiting: (() => void) | null = null;
  const shown: number[] = [];
  const states: MonitorState[] = [];
  const world = { ready: true, lengthMs, heard: null as number | null };
  const sound = {
    play: vi.fn((fromMs: number) => {
      if (speaks) world.heard = fromMs;
      return Promise.resolve();
    }),
    position: () => world.heard,
    pump: vi.fn(),
    stop: vi.fn(() => void (world.heard = null)),
  };
  const monitor = new Monitor({
    now: () => now,
    raf: (run) => {
      waiting = run;
      return 1;
    },
    caf: () => void (waiting = null),
    lengthMs: () => world.lengthMs,
    ready: () => world.ready,
    show: (ms) => shown.push(ms),
    sound,
    onChange: (state) => states.push(state),
  });
  const frame = (ms: number): void => {
    now += ms;
    if (world.heard !== null) world.heard += ms;
    const run = waiting;
    waiting = null;
    run?.();
  };
  /** Until what was asked of the loudspeaker has been answered. */
  const settled = async (): Promise<void> => {
    for (let turn = 0; turn < 5; turn++) await Promise.resolve();
  };
  return { monitor, world, sound, shown, states, frame, settled };
}

describe("playing the film", () => {
  it("shows it at the page's pace where nothing is heard, and ends on its last moment", async () => {
    const { monitor, frame, settled, shown } = page();
    monitor.play();
    await settled();
    frame(16);
    frame(1000);
    expect(monitor.current).toEqual({ status: "playing", ms: 1016 });
    frame(5000);
    expect(monitor.current).toEqual({ status: "ended", ms: 3000 });
    expect(shown.at(-1)).toBe(2999);
  });

  it("follows the loudspeaker where there is one, however long a frame took", async () => {
    const { monitor, world, frame, settled } = page({ speaks: true });
    monitor.play();
    await settled();
    frame(20);
    world.heard = 700;
    frame(0);
    expect(monitor.current.ms).toBe(700);
  });

  it("never goes back a moment when the sound stops being the clock", async () => {
    const { monitor, world, frame, settled, shown } = page({ speaks: true });
    monitor.play();
    await settled();
    frame(500);
    world.heard = null;
    frame(16);
    frame(16);
    expect(monitor.current.ms).toBe(532);
    expect([...shown].sort((a, b) => a - b)).toEqual(shown);
  });

  it("starts again from the start once it is over", async () => {
    const { monitor, frame, settled, sound } = page();
    monitor.play();
    await settled();
    frame(9000);
    monitor.toggle();
    await settled();
    expect(sound.play).toHaveBeenLastCalledWith(0);
  });
});

describe("a picture that is not decoded yet", () => {
  it("stops the clock and the sound, and both go on from there", async () => {
    const { monitor, world, sound, frame, settled, shown } = page({ speaks: true });
    monitor.play();
    await settled();
    frame(400);
    world.ready = false;
    frame(100);
    expect(monitor.current).toEqual({ status: "waiting", ms: 500 });
    frame(2000);
    expect(monitor.current.ms).toBe(500);
    expect(shown.at(-1)).toBe(400);
    world.ready = true;
    frame(16);
    await settled();
    expect(sound.play).toHaveBeenLastCalledWith(500);
    expect(monitor.current.status).toBe("playing");
  });
});

describe("a moment gone to", () => {
  it("is shown, still, when the film is still", () => {
    const { monitor, shown, sound } = page();
    monitor.seek(1200);
    expect(shown).toEqual([1200]);
    expect(monitor.current).toEqual({ status: "paused", ms: 1200 });
    expect(sound.play).not.toHaveBeenCalled();
  });

  it("is played on from when it is playing, and the answer to the play before is dropped", async () => {
    const { monitor, settled, frame } = page();
    monitor.play();
    monitor.seek(2000);
    await settled();
    frame(100);
    expect(monitor.current).toEqual({ status: "playing", ms: 2100 });
  });

  it("is in the film, wherever was asked for", () => {
    const { monitor } = page();
    monitor.seek(-5);
    expect(monitor.current.ms).toBe(0);
    monitor.seek(99_000);
    expect(monitor.current.ms).toBe(2999);
  });
});

describe("the film changed while it is shown", () => {
  it("is shown again at the same moment, or at its end if it is shorter now", () => {
    const { monitor, world, shown } = page();
    monitor.seek(2500);
    monitor.aside(() => void (world.lengthMs = 1000));
    expect(monitor.current).toEqual({ status: "paused", ms: 999 });
    expect(shown.at(-1)).toBe(999);
  });

  it("plays on, its sound made again", async () => {
    const { monitor, settled, frame, sound } = page({ speaks: true });
    monitor.play();
    await settled();
    frame(600);
    monitor.aside(() => undefined);
    await settled();
    expect(sound.play).toHaveBeenLastCalledWith(600);
    expect(monitor.current.status).toBe("playing");
  });
});

it("is silent and asks for nothing once it is paused", async () => {
  const { monitor, sound, settled, frame, shown } = page({ speaks: true });
  monitor.play();
  await settled();
  frame(100);
  monitor.pause();
  const count = shown.length;
  frame(100);
  expect(sound.stop).toHaveBeenCalled();
  expect(shown).toHaveLength(count);
  expect(monitor.current.status).toBe("paused");
});

it("waits for the last picture as for any other, when a late frame is past the end", async () => {
  const { monitor, world, frame, settled, shown } = page();
  monitor.play();
  await settled();
  frame(1000);
  world.ready = false;
  frame(5000);
  expect(monitor.current.status).toBe("waiting");
  expect(shown.at(-1)).toBe(1000);
  world.ready = true;
  frame(16);
  await settled();
  frame(16);
  expect(monitor.current).toEqual({ status: "ended", ms: 3000 });
  expect(shown.at(-1)).toBe(2999);
});
