import { event } from "@propfirmcore/telemetry";
import type { Infra } from "@/container.ts";
import { setKycVerified } from "./kyc.ts";

export function makeKyc({ db }: Pick<Infra, "db">) {
    return {
        setVerified: (userId: string, verified: boolean) => {
            event.set({
                "app.target_user.id": userId,
                "app.kyc.status": verified ? "verified" : "none",
            });
            return setKycVerified(db, userId, verified);
        },
    };
}

export type Kyc = ReturnType<typeof makeKyc>;
