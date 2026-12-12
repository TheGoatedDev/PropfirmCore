import { applyPayout } from "@propfirmcore/domain";
import type { Bridge } from "@/modules/brokers/domain/bridge.port.ts";

export const loopbackBridge: Bridge = {
    async withdraw(account, amount) {
        return applyPayout(account, amount);
    },
    async deposit(account, amount) {
        return applyPayout(account, -amount);
    },
    async freeze() {},
    async unfreeze() {},
    async provision(account) {
        return { login: account.id, password: "loopback" };
    },
    async closePosition() {},
};
