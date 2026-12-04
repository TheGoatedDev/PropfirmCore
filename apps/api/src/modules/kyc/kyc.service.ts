import type { Infra } from "@/container.ts";
import { setKycVerified } from "./kyc.ts";

export function makeKyc({ db }: Pick<Infra, "db">) {
    return {
        setVerified: (userId: string, verified: boolean) =>
            setKycVerified(db, userId, verified),
    };
}

export type Kyc = ReturnType<typeof makeKyc>;
