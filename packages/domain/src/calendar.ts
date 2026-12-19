import { TZDate } from "@date-fns/tz";
import type { DailyClose } from "@propfirmcore/contracts/firm";
import {
    addDays,
    format,
    isValid,
    isWeekend as onWeekend,
    parseISO,
} from "date-fns";

function inZone(iso: string, tz: string): TZDate {
    const dt = new TZDate(parseISO(iso).getTime(), tz);
    if (!isValid(dt)) {
        throw new Error(`bad ts: ${iso}`);
    }
    return dt;
}

export function tradingDayKey(iso: string, dailyClose: DailyClose): string {
    const dt = inZone(iso, dailyClose.tz);
    const day = format(dt, "HH:mm") >= dailyClose.time ? addDays(dt, 1) : dt;
    return format(day, "yyyy-MM-dd");
}

export function isWeekend(iso: string, tz: string): boolean {
    return onWeekend(inZone(iso, tz));
}
