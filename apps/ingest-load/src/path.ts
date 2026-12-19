import { tz } from "@date-fns/tz";
import type { Ruleset } from "@propfirmcore/contracts/firm";
import {
    addMilliseconds,
    isValid,
    parseISO,
    addDays as plusDays,
} from "date-fns";

export const behaviors = ["passEval", "blowMaxDd", "blowDailyDd"] as const;
export type Behavior = (typeof behaviors)[number];

export type Step =
    | { kind: "snapshot"; equity: number; balance: number; ts: string }
    | { kind: "fills"; ts: string };

export interface Path {
    lastBalance: number;
    lastEquity: number;
    lastTs: string;
    steps: Step[];
}

const utc = tz("UTC");

function parse(iso: string): Date {
    const dt = parseISO(iso);
    if (!isValid(dt)) {
        throw new Error(`bad ts: ${iso}`);
    }
    return dt;
}

export function addDays(iso: string, days: number): string {
    return new Date(+plusDays(parse(iso), days, { in: utc })).toISOString();
}

export function addMs(iso: string, ms: number): string {
    return addMilliseconds(parse(iso), ms).toISOString();
}

function snap(equity: number, ts: string): Step {
    return { kind: "snapshot", equity, balance: equity, ts };
}

function lastSnapshot(steps: Step[]): Extract<Step, { kind: "snapshot" }> {
    for (let i = steps.length - 1; i >= 0; i -= 1) {
        const s = steps[i];
        if (s?.kind === "snapshot") {
            return s;
        }
    }
    throw new Error("path has no snapshot");
}

export function planPath(input: {
    behavior: Behavior;
    startBalance: number;
    ruleset: Ruleset;
    originTs: string;
}): Path {
    const { behavior, startBalance, ruleset, originTs } = input;
    const steps: Step[] = [];

    if (behavior === "passEval") {
        const days = ruleset.minTradingDays;
        for (let i = 0; i < days; i += 1) {
            const ts = addDays(originTs, i);
            steps.push({ kind: "fills", ts });
            steps.push(snap(startBalance, ts));
        }
        const ts = addDays(originTs, Math.max(days - 1, 0));
        steps.push(snap(startBalance * (1 + ruleset.profitTarget), ts));
    } else if (behavior === "blowMaxDd") {
        steps.push({ kind: "fills", ts: originTs });
        steps.push(snap(startBalance * (1 - ruleset.maxDrawdown), originTs));
    } else {
        steps.push({ kind: "fills", ts: originTs });
        steps.push(snap(startBalance * (1 - ruleset.dailyDrawdown), originTs));
    }

    const last = lastSnapshot(steps);
    return {
        steps,
        lastEquity: last.equity,
        lastBalance: last.balance,
        lastTs: last.ts,
    };
}
