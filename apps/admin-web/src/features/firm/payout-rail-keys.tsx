import {
    errorMessage,
    listPayoutRailCredentials,
    listPayoutRailCredentialsQueryKey,
    replacePayoutRailCredentials,
} from "@propfirmcore/api-client";
import { Button } from "@propfirmcore/ui/components/button";
import {
    Form,
    FormDescription,
    FormField,
    FormItem,
    FormLabel,
    FormMessage,
} from "@propfirmcore/ui/components/form";
import { Input } from "@propfirmcore/ui/components/input";
import { SettingsSection } from "@propfirmcore/ui/components/settings";
import { toast } from "@propfirmcore/ui/components/sonner";
import { StatusBadge } from "@propfirmcore/ui/components/status-badge";
import { Textarea } from "@propfirmcore/ui/components/textarea";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";
import type { ControllerProps, FieldValues } from "react-hook-form";
import { useForm } from "react-hook-form";

interface KeyField {
    help: string;
    label: string;
    multiline?: boolean;
    name: string;
    optional?: boolean;
    placeholder?: string;
    secret?: boolean;
}

interface RailKeys {
    description: string;
    fields: KeyField[];
    rail: "webhook" | "wise" | "usdc";
    title: string;
}

const railKeys: RailKeys[] = [
    {
        rail: "webhook",
        title: "Webhook rail secret",
        description:
            "Save the secret first, then choose Signed webhook for a destination kind above.",
        fields: [
            {
                name: "signingSecret",
                label: "Signing secret",
                placeholder: "whsec_…",
                secret: true,
                help: "A Standard Webhooks secret your payer service also holds. It signs our sends and verifies its callbacks.",
            },
        ],
    },
    {
        rail: "wise",
        title: "Wise",
        description:
            "Pays bank payouts from your Wise balance. Save these, choose Wise for bank payouts above, then subscribe /v1/payout-webhooks/wise to transfers#state-change in Wise.",
        fields: [
            {
                name: "apiToken",
                label: "API token",
                secret: true,
                help: "Settings, API tokens, with full access.",
            },
            {
                name: "profileId",
                label: "Business profile ID",
                placeholder: "12345678",
                help: "The profile cash is paid from.",
            },
            {
                name: "webhookPublicKey",
                label: "Webhook public key",
                multiline: true,
                placeholder: "-----BEGIN PUBLIC KEY-----",
                help: "Wise's signing key from its webhook docs: the sandbox key for sandbox, the live key for live.",
            },
            {
                name: "scaPrivateKey",
                label: "SCA private key",
                multiline: true,
                optional: true,
                secret: true,
                placeholder: "-----BEGIN PRIVATE KEY-----",
                help: "Needed for UK and EEA profiles: upload its public key in Wise so funding can pass Strong Customer Authentication.",
            },
            {
                name: "apiUrl",
                label: "API URL",
                optional: true,
                placeholder: "https://api.wise.com",
                help: "Leave empty for live. Sandbox: https://api.wise-sandbox.com.",
            },
        ],
    },
    {
        rail: "usdc",
        title: "USDC (Circle)",
        description:
            "Pays crypto payouts in USDC from a Circle developer-controlled wallet. The wallet's chain is the payout chain; it needs gas or Circle Gas Station. Then subscribe /v1/payout-webhooks/usdc to transactions.outbound in Circle.",
        fields: [
            {
                name: "apiKey",
                label: "API key",
                secret: true,
                placeholder: "LIVE_API_KEY:…",
                help: "From the Circle developer console.",
            },
            {
                name: "entitySecret",
                label: "Entity secret",
                secret: true,
                help: "The 32-byte hex secret you registered with Circle.",
            },
            {
                name: "walletId",
                label: "Wallet ID",
                help: "The wallet payouts are sent from.",
            },
            {
                name: "tokenId",
                label: "USDC token ID",
                help: "Circle's id for USDC on the wallet's chain.",
            },
            {
                name: "apiUrl",
                label: "API URL",
                optional: true,
                placeholder: "https://api.circle.com",
                help: "Leave empty unless Circle gave you another host.",
            },
        ],
    },
];

function KeyInput({
    field: f,
    ...field
}: {
    field: KeyField;
    id: string;
    invalid: boolean;
    name: string;
    onBlur: () => void;
    onChange: (v: string) => void;
    value: string;
}) {
    const { id, onChange } = field;
    const change = useCallback(
        (e: { target: { value: string } }) => onChange(e.target.value),
        [onChange]
    );
    const common = {
        "aria-invalid": field.invalid || undefined,
        "data-testid": id,
        id,
        name: field.name,
        onBlur: field.onBlur,
        onChange: change,
        placeholder: f.placeholder,
        value: field.value,
    };
    return f.multiline ? (
        <Textarea {...common} className="font-mono text-xs" rows={4} />
    ) : (
        <Input
            {...common}
            autoComplete="off"
            type={f.secret ? "password" : "text"}
        />
    );
}

function RailKeysForm({ keys }: { keys: RailKeys }) {
    const qc = useQueryClient();
    const creds = useQuery({
        queryKey: listPayoutRailCredentialsQueryKey(),
        queryFn: () => listPayoutRailCredentials(),
    });
    const empty = useMemo(
        () => Object.fromEntries(keys.fields.map((f) => [f.name, ""])),
        [keys]
    );
    const form = useForm<FieldValues>({ defaultValues: empty });
    const save = useMutation({
        mutationFn: (values: FieldValues) =>
            replacePayoutRailCredentials({
                path: { rail: keys.rail },
                // Empty optional fields are left out, not sent as "".
                body: Object.fromEntries(
                    Object.entries(values).filter(([, v]) => v !== "")
                ) as Record<string, string>,
            }),
        onSuccess: async () => {
            form.reset(empty);
            toast.success(`${keys.title} saved`);
            await qc.invalidateQueries({
                queryKey: listPayoutRailCredentialsQueryKey(),
            });
        },
    });
    const set = creds.data?.data.find((c) => c.rail === keys.rail);
    const render = useCallback(
        (f: KeyField): ControllerProps<FieldValues, string>["render"] =>
            ({ field, fieldState }) => (
                <FormItem className="sm:col-span-2">
                    <FormLabel htmlFor={`rail-key-${keys.rail}-${f.name}`}>
                        {f.label}
                        {f.optional ? (
                            <span className="text-muted-foreground font-normal">
                                {" "}
                                (optional)
                            </span>
                        ) : null}
                    </FormLabel>
                    <KeyInput
                        field={f}
                        id={`rail-key-${keys.rail}-${f.name}`}
                        invalid={fieldState.invalid}
                        name={field.name}
                        onBlur={field.onBlur}
                        onChange={field.onChange}
                        value={String(field.value ?? "")}
                    />
                    <FormDescription>{f.help}</FormDescription>
                    <FormMessage>{fieldState.error?.message}</FormMessage>
                </FormItem>
            ),
        [keys.rail]
    );
    const submit = useMemo(
        () => form.handleSubmit((values) => save.mutate(values)),
        [form, save]
    );

    return (
        <Form {...form}>
            <form data-testid={`rail-keys-${keys.rail}`} onSubmit={submit}>
                <SettingsSection
                    description={keys.description}
                    title={keys.title}
                >
                    <p className="flex items-center gap-2 text-sm sm:col-span-2">
                        <StatusBadge status={set?.set ? "active" : "pending"}>
                            {set?.set ? "Set" : "Not set"}
                        </StatusBadge>
                        <span className="text-muted-foreground">
                            {set?.set
                                ? `Saved, ending ${set.last4 ?? "····"}. Saving again replaces every field.`
                                : "This rail stays off until these are saved."}
                        </span>
                    </p>
                    {keys.fields.map((f) => (
                        <FormField
                            control={form.control}
                            key={f.name}
                            name={f.name}
                            render={render(f)}
                            rules={{
                                required: f.optional
                                    ? false
                                    : `${f.label} is required.`,
                            }}
                        />
                    ))}
                    <div className="flex items-center gap-3 sm:col-span-2">
                        <Button
                            data-testid={`rail-keys-save-${keys.rail}`}
                            disabled={save.isPending}
                            type="submit"
                        >
                            {set?.set ? "Replace" : "Save"}
                        </Button>
                        <FormMessage>
                            {save.error
                                ? errorMessage(save.error, "Save failed")
                                : null}
                        </FormMessage>
                    </div>
                </SettingsSection>
            </form>
        </Form>
    );
}

/** Payout rail secrets: write-only. Reads show whether set and the last 4. */
export function PayoutRailKeys() {
    return (
        <>
            {railKeys.map((k) => (
                <RailKeysForm key={k.rail} keys={k} />
            ))}
        </>
    );
}
