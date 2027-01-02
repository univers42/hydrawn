import { describe, expect, it } from "vitest";
import { Speaker, type Out } from "./speaker.ts";
import { RATE } from "./synth.ts";

describe("the film's sound, laid ahead", () => {
  it("asks for no stretch twice when one asked for before a jump comes after it", async () => {
    const asked: { from: number; give: () => void }[] = [];
    const source = () => ({
      connect: () => undefined,
      start: () => undefined,
      stop: () => undefined,
      disconnect: () => undefined,
    });
    const out = {
      currentTime: 0,
      state: "running",
      destination: {},
      createBuffer: () => ({ getChannelData: () => new Float32Array(RATE) }),
      createBufferSource: source,
      resume: () => Promise.resolve(),
    } as unknown as Out;
    const speaker = new Speaker(
      out,
      (from, length) =>
        new Promise((resolve) => {
          asked.push({ from, give: () => resolve([new Float32Array(length)]) });
        }),
      () => RATE * 60,
    );
    const settled = async (): Promise<void> => {
      for (let turn = 0; turn < 8; turn++) await Promise.resolve();
    };
    void speaker.play(0);
    asked[0]!.give();
    await settled();
    // The second stretch is on its way when she jumps to ten seconds.
    const late = asked[1]!;
    void speaker.play(10_000);
    asked[2]!.give();
    await settled();
    late.give();
    await settled();
    speaker.pump();
    const froms = asked.map(({ from }) => from);
    expect(new Set(froms).size).toBe(froms.length);
  });
});
