import { applyPayout } from "@propfirmcore/domain";
import type { Bridge } from "@/modules/brokers/domain/bridge.port.ts";

// applyPayout is pure and never throws, so sync returns keep rejection semantics.
export const loopbackBridge: Bridge = {
    withdraw(account, amount) {
        return Promise.resolve(applyPayout(account, amount));
    },
    deposit(account, amount) {
        return Promise.resolve(applyPayout(account, -amount));
    },
    freeze() {
        return Promise.resolve();
    },
    unfreeze() {
        return Promise.resolve();
    },
    provision(account) {
        return Promise.resolve({ login: account.id, password: "loopback" });
    },
    closePosition() {
        return Promise.resolve();
    },
};
