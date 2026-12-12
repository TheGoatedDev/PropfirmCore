import type { EventFields } from "@propfirmcore/telemetry";

type SloClass = EventFields["app.slo.class"];

/**
 * Latency class per operationId (docs/slo.md). `interactive` is 300 ms for
 * reads that block the UI, `heavy` is 5 s for reports. Every other route is
 * `standard` (1 s), including bridge calls, which may retry.
 */
const classes: Record<string, SloClass> = {
    getMe: "interactive",
    getFirm: "interactive",
    listProducts: "interactive",
    getPayment: "interactive",
    getPayout: "interactive",
    getRole: "interactive",
    listRoles: "interactive",
    getTradingAccount: "interactive",
    getUser: "interactive",
    getStatsOverview: "heavy",
};

export const sloClassOf = (operationId: string | undefined): SloClass =>
    (operationId && classes[operationId]) || "standard";
