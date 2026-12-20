import { bridgePayloadSchema } from "@propfirmcore/contracts/brokers";
import { fromMinor } from "@propfirmcore/contracts/shared";
import { Webhook } from "standardwebhooks";
import type { BridgeAction, MockBook } from "./book.ts";
import { applyAction, provisionBook } from "./book.ts";

/** A verified Standard Webhooks payload as the book's action (major units). */
function actionOf(
    raw: string,
    secret: string | undefined,
    headers: Record<string, string>
): BridgeAction | "unsigned" | "invalid" {
    let body: unknown;
    try {
        body = secret
            ? new Webhook(secret, { format: "raw" }).verify(raw, headers)
            : JSON.parse(raw);
    } catch {
        return secret ? "unsigned" : "invalid";
    }
    const parsed = bridgePayloadSchema.safeParse(body);
    if (!parsed.success) {
        return "invalid";
    }
    const e = parsed.data;
    switch (e.type) {
        case "account.withdrawn":
        case "account.deposited":
            return {
                action: e.type === "account.withdrawn" ? "withdraw" : "deposit",
                accountId: e.data.accountId,
                amount: fromMinor(e.data.amount, e.data.currency),
            };
        case "account.frozen":
            return { action: "freeze", accountId: e.data.accountId };
        case "account.unfrozen":
            return { action: "unfreeze", accountId: e.data.accountId };
        case "account.provisioned":
            return {
                action: "provision",
                accountId: e.data.accountId,
                balance: fromMinor(e.data.balance, e.data.currency),
            };
        case "position.closed":
            return {
                action: "closePosition",
                accountId: e.data.accountId,
                positionId: e.data.positionId,
            };
        default:
            return e satisfies never;
    }
}

export interface BridgeResult {
    body?: { login: string; password: string };
    status: number;
}

/** `secret` is the Bridge key: the API signs with it (Standard Webhooks). */
export function handleBridge(
    books: Map<string, MockBook>,
    secret: string | undefined,
    headers: Record<string, string>,
    raw: string
): BridgeResult {
    const action = actionOf(raw, secret, headers);
    if (action === "unsigned") {
        return { status: 401 };
    }
    if (action === "invalid") {
        return { status: 400 };
    }
    const parsed = { data: action };
    if (parsed.data.action === "provision") {
        const existing = books.get(parsed.data.accountId);
        const book =
            existing ??
            provisionBook(parsed.data.accountId, parsed.data.balance);
        books.set(parsed.data.accountId, book);
        return {
            status: 200,
            body: {
                login: book.account.brokerLogin,
                password: book.account.brokerPassword,
            },
        };
    }
    const book = books.get(parsed.data.accountId);
    if (!book) {
        return { status: 404 };
    }
    const id = headers["webhook-id"];
    book.seen ??= new Set();
    if (id && book.seen.has(id)) {
        return { status: 204 };
    }
    if (id) {
        book.seen.add(id);
    }
    applyAction(book, parsed.data);
    return { status: 204 };
}
