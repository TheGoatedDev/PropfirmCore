import { zodResolver } from "@hookform/resolvers/zod";
import { byUrl, errorMessage } from "@propfirmcore/api-client";
import { setBridgeKeyBodySchema } from "@propfirmcore/contracts/brokers";
import type { BrokerView } from "@propfirmcore/contracts/firm";
import {
    Alert,
    AlertDescription,
    AlertTitle,
} from "@propfirmcore/ui/components/alert";
import { Badge } from "@propfirmcore/ui/components/badge";
import { Button } from "@propfirmcore/ui/components/button";
import { useConfirm } from "@propfirmcore/ui/components/confirm-dialog";
import { Form, FormField } from "@propfirmcore/ui/components/form";
import { Input } from "@propfirmcore/ui/components/input";
import { Label } from "@propfirmcore/ui/components/label";
import { SettingsSection } from "@propfirmcore/ui/components/settings";
import { toast } from "@propfirmcore/ui/components/sonner";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useForm } from "react-hook-form";
import type { z } from "zod";
import { create } from "zustand";
import {
    enableBridge,
    revokeIngestKey,
    rotateIngestKey,
    setBridgeKey,
} from "@/features/firm/firm-api.ts";
import { useUi } from "@/hooks/use-ui.ts";

/** The one-time Ingest key, held in memory only until the Admin dismisses it. */
export const useRevealedKey = create<{
    revealed: { brokerId: string; key: string } | null;
    reveal: (brokerId: string, key: string) => void;
    dismiss: () => void;
}>()((set) => ({
    revealed: null,
    reveal: (brokerId, key) => set({ revealed: { brokerId, key } }),
    dismiss: () => set({ revealed: null }),
}));

function KeyStatus({ set, testId }: { set: boolean; testId: string }) {
    return (
        <Badge data-testid={testId} variant={set ? "success" : "destructive"}>
            {set ? "Set" : "Missing"}
        </Badge>
    );
}

function IngestKey({ broker }: { broker: BrokerView }) {
    const setError = useUi((s) => s.setError);
    const qc = useQueryClient();
    const revealed = useRevealedKey((s) =>
        s.revealed?.brokerId === broker.id ? s.revealed.key : null
    );
    const reveal = useRevealedKey((s) => s.reveal);
    const dismiss = useRevealedKey((s) => s.dismiss);
    const confirm = useConfirm();
    const [copied, setCopied] = useState(false);

    const rotate = useMutation({
        mutationFn: () => rotateIngestKey(broker.id),
        onSuccess: (key) => {
            setError(null);
            setCopied(false);
            reveal(broker.id, key);
            void qc.invalidateQueries({ predicate: byUrl("/firm") });
        },
        onError: (err) => setError(errorMessage(err, "Rotate failed")),
    });
    const revoke = useMutation({
        mutationFn: () => revokeIngestKey(broker.id),
        onSuccess: () => {
            setError(null);
            dismiss();
            toast.success("Ingest key revoked");
            void qc.invalidateQueries({ predicate: byUrl("/firm") });
        },
        onError: (err) => setError(errorMessage(err, "Revoke failed")),
    });

    return (
        <SettingsSection
            description={
                <>
                    The broker sends this as <code>Authorization: Bearer</code>{" "}
                    when it pushes snapshots and fills. Without it, ingest is
                    refused.
                </>
            }
            fields="space-y-3"
            title="Ingest key"
        >
            <div className="flex items-center gap-2 text-sm">
                <span className="text-muted-foreground">Status</span>
                <KeyStatus
                    set={broker.hasIngestKey}
                    testId="broker-ingest-status"
                />
            </div>
            {revealed ? (
                <Alert data-testid="broker-ingest-revealed">
                    <AlertTitle>Copy this key now</AlertTitle>
                    <AlertDescription className="space-y-2">
                        <p>It is shown once. Rotate again if you lose it.</p>
                        <div className="flex gap-2">
                            <Input
                                aria-label="New ingest key"
                                className="font-mono"
                                data-testid="broker-ingest-key"
                                onFocus={(e) => e.currentTarget.select()}
                                readOnly
                                value={revealed}
                            />
                            <Button
                                data-testid="broker-ingest-copy"
                                onClick={() => {
                                    void navigator.clipboard
                                        .writeText(revealed)
                                        .then(() => setCopied(true));
                                }}
                                type="button"
                                variant="outline"
                            >
                                {copied ? "Copied" : "Copy"}
                            </Button>
                            <Button
                                data-testid="broker-ingest-done"
                                onClick={dismiss}
                                type="button"
                            >
                                Done
                            </Button>
                        </div>
                    </AlertDescription>
                </Alert>
            ) : null}
            <div className="flex gap-2">
                <Button
                    data-testid="broker-ingest-rotate"
                    disabled={rotate.isPending}
                    onClick={async () => {
                        if (
                            broker.hasIngestKey &&
                            !(await confirm({
                                title: "Rotate the ingest key?",
                                description:
                                    "The current key stops working now. Update the bridge with the new key before it sends again.",
                                confirmLabel: "Rotate key",
                                variant: "destructive",
                                testId: "broker-ingest-rotate-confirm",
                            }))
                        ) {
                            return;
                        }
                        rotate.mutate();
                    }}
                    type="button"
                    variant="outline"
                >
                    {broker.hasIngestKey ? "Rotate" : "Generate"}
                </Button>
                {broker.hasIngestKey ? (
                    <Button
                        data-testid="broker-ingest-revoke"
                        disabled={revoke.isPending}
                        onClick={async () => {
                            const ok = await confirm({
                                title: "Revoke the ingest key?",
                                description:
                                    "Ingest for this broker is refused until you generate a new key.",
                                confirmLabel: "Revoke key",
                                variant: "destructive",
                                testId: "broker-ingest-revoke-confirm",
                            });
                            if (ok) {
                                revoke.mutate();
                            }
                        }}
                        type="button"
                        variant="ghost"
                    >
                        Revoke
                    </Button>
                ) : null}
            </div>
        </SettingsSection>
    );
}

function BridgeKey({ broker }: { broker: BrokerView }) {
    const setError = useUi((s) => s.setError);
    const qc = useQueryClient();
    // The API's PUT body schema; Clear sends null without the form.
    const form = useForm<
        z.input<typeof setBridgeKeyBodySchema>,
        unknown,
        z.output<typeof setBridgeKeyBodySchema>
    >({
        resolver: zodResolver(setBridgeKeyBodySchema),
        defaultValues: { bridgeKey: "" },
    });
    const value = form.watch("bridgeKey");
    const save = useMutation({
        mutationFn: (key: string | null) => setBridgeKey(broker.id, key),
        onSuccess: (_, key) => {
            setError(null);
            form.reset({ bridgeKey: "" });
            toast.success(key ? "Bridge key saved" : "Bridge key cleared");
            void qc.invalidateQueries({ predicate: byUrl("/firm") });
        },
        onError: (err) => setError(errorMessage(err, "Save failed")),
    });

    return (
        <SettingsSection
            description={
                <>
                    Signs every call to the bridge URL (Standard Webhooks). A
                    replaced key keeps signing for 24 hours so the bridge can
                    switch over. Write-only: it is never shown again.
                </>
            }
            fields="space-y-3"
            title="Bridge key"
        >
            <Form {...form}>
                <form
                    className="space-y-2"
                    noValidate
                    onSubmit={form.handleSubmit((v) =>
                        save.mutate(v.bridgeKey)
                    )}
                >
                    <div className="flex items-center gap-2 text-sm">
                        <span className="text-muted-foreground">Status</span>
                        <KeyStatus
                            set={broker.hasBridgeKey}
                            testId="broker-bridge-status"
                        />
                    </div>
                    <Label className="sr-only" htmlFor="broker-bridge-key">
                        Bridge key
                    </Label>
                    <div className="flex gap-2">
                        <FormField
                            control={form.control}
                            name="bridgeKey"
                            render={({ field }) => (
                                <Input
                                    autoComplete="off"
                                    data-testid="broker-bridge-key"
                                    id="broker-bridge-key"
                                    placeholder={
                                        broker.hasBridgeKey
                                            ? "Replace key"
                                            : "Key"
                                    }
                                    type="password"
                                    {...field}
                                    value={field.value ?? ""}
                                />
                            )}
                        />
                        <Button
                            data-testid="broker-bridge-key-save"
                            disabled={!value || save.isPending}
                            type="submit"
                        >
                            Save
                        </Button>
                        {broker.hasBridgeKey ? (
                            <Button
                                data-testid="broker-bridge-key-clear"
                                disabled={save.isPending}
                                onClick={() => save.mutate(null)}
                                type="button"
                                variant="ghost"
                            >
                                Clear
                            </Button>
                        ) : null}
                    </div>
                </form>
            </Form>
        </SettingsSection>
    );
}

/** Shown only when failed deliveries disabled the bridge. */
function BridgeDisabled({
    broker,
    disabledAt,
}: {
    broker: BrokerView;
    disabledAt: string;
}) {
    const setError = useUi((s) => s.setError);
    const qc = useQueryClient();
    const enable = useMutation({
        mutationFn: () => enableBridge(broker.id),
        onSuccess: () => {
            setError(null);
            toast.success("Bridge re-enabled");
            void qc.invalidateQueries({ predicate: byUrl("/firm") });
        },
        onError: (err) => setError(errorMessage(err, "Re-enable failed")),
    });
    return (
        <Alert data-testid="broker-bridge-disabled" variant="destructive">
            <AlertTitle>Bridge disabled</AlertTitle>
            <AlertDescription className="space-y-2">
                <p>
                    Deliveries failed too many times in a row, so calls to this
                    bridge stopped on {new Date(disabledAt).toLocaleString()}.
                    Payouts, freezes and new accounts on this broker fail until
                    you fix the bridge and re-enable it.
                </p>
                <Button
                    data-testid="broker-bridge-enable"
                    disabled={enable.isPending}
                    onClick={() => enable.mutate()}
                    type="button"
                    variant="outline"
                >
                    Re-enable bridge
                </Button>
            </AlertDescription>
        </Alert>
    );
}

export function BrokerCredentials({ broker }: { broker: BrokerView }) {
    return (
        // Continues the form's section list, so the first block keeps its rule.
        <div className="[&>section:first-child]:border-t [&>section:first-child]:pt-6">
            {broker.bridgeDisabledAt ? (
                <BridgeDisabled
                    broker={broker}
                    disabledAt={broker.bridgeDisabledAt}
                />
            ) : null}
            <IngestKey broker={broker} />
            {broker.bridge.provider === "webhook" ? (
                <BridgeKey broker={broker} />
            ) : null}
        </div>
    );
}
