import { describe, expect, it, vi } from "vitest";
import { makeTicker } from "./ticker.ts";

describe("makeTicker", () => {
    it("reports a failed tick instead of rejecting", async () => {
        const down = new TypeError("fetch failed");
        const onError = vi.fn();
        const run = makeTicker(() => Promise.reject(down), onError);
        await expect(run()).resolves.toBeUndefined();
        expect(onError).toHaveBeenCalledWith(down);
    });

    it("skips a tick while the last one still runs", async () => {
        let finish: () => void = () => undefined;
        const tick = vi.fn(
            () =>
                new Promise<void>((resolve) => {
                    finish = resolve;
                })
        );
        const run = makeTicker(tick, vi.fn());
        const first = run();
        await run();
        expect(tick).toHaveBeenCalledTimes(1);
        finish();
        await first;
        void run();
        expect(tick).toHaveBeenCalledTimes(2);
    });
});
