import { describe, expect, it, vi } from "vitest";
import { makeTicker } from "./ticker.ts";

describe("makeTicker", () => {
    it("reports a failed tick instead of rejecting", async () => {
        const down = new TypeError("fetch failed");
        const onError = vi.fn();
        const run = makeTicker(() => Promise.reject(down), { onError });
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
        const run = makeTicker(tick, { onError: vi.fn() });
        const first = run();
        await run();
        expect(tick).toHaveBeenCalledTimes(1);
        finish();
        await first;
        void run();
        expect(tick).toHaveBeenCalledTimes(2);
    });

    it("reports an outage once, then its end once", async () => {
        const api: { up: boolean } = { up: false };
        const onError = vi.fn();
        const onRecover = vi.fn();
        const run = makeTicker(
            () =>
                api.up ? Promise.resolve() : Promise.reject(new Error("down")),
            { onError, onRecover }
        );
        await run();
        await run();
        expect(onError).toHaveBeenCalledTimes(1);
        api.up = true;
        await run();
        await run();
        expect(onRecover).toHaveBeenCalledTimes(1);
        api.up = false;
        await run();
        expect(onError).toHaveBeenCalledTimes(2);
    });
});
