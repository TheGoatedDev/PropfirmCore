import { formatEnum } from "@propfirmcore/ui/lib/format";
import type { LucideIcon } from "lucide-react";
import {
    Ban,
    Banknote,
    Check,
    CircleDot,
    Clock,
    Flag,
    Loader,
    Mail,
    Send,
    ShieldAlert,
    ShieldCheck,
    ShieldX,
    TriangleAlert,
    Undo2,
    X,
} from "lucide-react";
import type * as React from "react";

import { Badge } from "./badge";

type Tone = "success" | "warning" | "flag" | "info" | "destructive" | "outline";

// One look per domain status. The icon gives every tone a shape, so status
// never rests on color alone.
const statuses: Record<string, { tone: Tone; icon: LucideIcon }> = {
    // Trading account
    active: { tone: "info", icon: CircleDot },
    passed: { tone: "success", icon: Check },
    failed: { tone: "destructive", icon: X },
    // Payout and payment
    pending: { tone: "warning", icon: Clock },
    withdrawing: { tone: "warning", icon: Loader },
    approved: { tone: "info", icon: Check },
    rejected: { tone: "destructive", icon: X },
    paid: { tone: "success", icon: Banknote },
    canceled: { tone: "outline", icon: Ban },
    refunded: { tone: "outline", icon: Undo2 },
    disputed: { tone: "flag", icon: ShieldAlert },
    charged_back: { tone: "destructive", icon: ShieldX },
    // Breach severity
    warn: { tone: "warning", icon: TriangleAlert },
    flag: { tone: "flag", icon: Flag },
    fail: { tone: "destructive", icon: X },
    // Payout destination and rail. A held destination borrows `pending`: `held` is Commission's.
    unconfirmed: { tone: "warning", icon: Mail },
    usable: { tone: "success", icon: Check },
    sending: { tone: "info", icon: Send },
    // Commission
    accrued: { tone: "info", icon: CircleDot },
    held: { tone: "flag", icon: ShieldAlert },
    reversed: { tone: "outline", icon: Undo2 },
    clawback: { tone: "destructive", icon: Undo2 },
    adjustment: { tone: "outline", icon: CircleDot },
    disabled: { tone: "destructive", icon: Ban },
    // User
    banned: { tone: "destructive", icon: Ban },
    // KYC
    none: { tone: "outline", icon: CircleDot },
    requires_input: { tone: "warning", icon: TriangleAlert },
    verified: { tone: "success", icon: ShieldCheck },
};

function StatusBadge({
    status,
    children,
    ...props
}: { status: string; children?: React.ReactNode } & Omit<
    React.ComponentProps<typeof Badge>,
    "variant" | "children"
>) {
    const known = statuses[status.toLowerCase()];
    const Icon = known?.icon;
    return (
        <Badge variant={known?.tone ?? "outline"} {...props}>
            {Icon ? <Icon aria-hidden data-icon="inline-start" /> : null}
            {children ?? formatEnum(status)}
        </Badge>
    );
}

export { StatusBadge };
