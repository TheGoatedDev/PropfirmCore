import { describe, expect, it } from "vitest";
import { isWeekend, tradingDayKey } from "./calendar.ts";

const ny = { tz: "America/New_York", time: "17:00" };

describe("tradingDayKey", () => {
    it("rolls at the close in the firm zone, across a DST change", () => {
        // 16:30 EST, before the close.
        expect(tradingDayKey("2026-03-07T21:30:00.000Z", ny)).toBe(
            "2026-03-07",
        );
        // 17:30 EDT, the day DST starts: after the close.
        expect(tradingDayKey("2026-03-08T21:30:00.000Z", ny)).toBe(
            "2026-03-09",
        );
    });

    it("throws on a bad timestamp or zone", () => {
        expect(() => tradingDayKey("nope", ny)).toThrow("bad ts");
        expect(() =>
            tradingDayKey("2026-03-07T21:30:00.000Z", {
                tz: "Not/AZone",
                time: "17:00",
            }),
        ).toThrow("bad ts");
    });
});

describe("isWeekend", () => {
    it("reads the weekday in the given zone", () => {
        const fridayEvening = "2026-01-16T23:30:00.000Z";
        expect(isWeekend(fridayEvening, "America/New_York")).toBe(false);
        expect(isWeekend(fridayEvening, "Asia/Tokyo")).toBe(true);
    });
});
