import { zodResolver } from "@hookform/resolvers/zod";
import {
    errorMessage,
    listKycCredentials,
    listKycCredentialsQueryKey,
    replaceKycCredentials,
} from "@propfirmcore/api-client";
import type { KycCredentialProvider } from "@propfirmcore/contracts/kyc";
import {
    kycCredentialProviders,
    kycKeysSchemas,
} from "@propfirmcore/contracts/kyc";
import { Button } from "@propfirmcore/ui/components/button";
import {
    Form,
    FormDescription,
    FormItem,
    FormLabel,
    FormMessage,
} from "@propfirmcore/ui/components/form";
import { Input } from "@propfirmcore/ui/components/input";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@propfirmcore/ui/components/select";
import { SettingsSection } from "@propfirmcore/ui/components/settings";
import { toast } from "@propfirmcore/ui/components/sonner";
import { StatusBadge } from "@propfirmcore/ui/components/status-badge";
import { kycProviderLabel } from "@propfirmcore/ui/lib/kyc";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useState } from "react";
import type { Control } from "react-hook-form";
import { useController, useForm } from "react-hook-form";

interface Field {
    description: string;
    label: string;
    name: string;
    placeholder?: string;
    /** Masked: a key or secret. */
    secret: boolean;
}

const webhookHelp = (p: KycCredentialProvider) =>
    `From the webhook that points at /v1/kyc-webhooks/${p}.`;

const fields: Record<KycCredentialProvider, Field[]> = {
    stripe: [
        {
            name: "secretKey",
            label: "Secret key",
            placeholder: "sk_live_…",
            description: "A secret or restricted key with Identity access.",
            secret: true,
        },
        {
            name: "webhookSecret",
            label: "Webhook signing secret",
            placeholder: "whsec_…",
            description: webhookHelp("stripe"),
            secret: true,
        },
    ],
    sumsub: [
        {
            name: "appToken",
            label: "App token",
            placeholder: "prd:…",
            description: "From Dev space, App tokens.",
            secret: true,
        },
        {
            name: "secretKey",
            label: "Secret key",
            description: "Shown once when the app token is made.",
            secret: true,
        },
        {
            name: "webhookSecret",
            label: "Webhook secret key",
            description: webhookHelp("sumsub"),
            secret: true,
        },
        {
            name: "levelName",
            label: "Level name",
            placeholder: "basic-kyc-level",
            description: "The verification level traders go through.",
            secret: false,
        },
    ],
    veriff: [
        {
            name: "apiKey",
            label: "API key",
            description: "From Integrations, your integration, API keys.",
            secret: true,
        },
        {
            name: "sharedSecret",
            label: "Shared secret key",
            description: "Signs webhooks. Same page as the API key.",
            secret: true,
        },
        {
            name: "baseUrl",
            label: "Base URL",
            placeholder: "https://api-eu.veriff.com",
            description: "Shown with your API keys.",
            secret: false,
        },
    ],
    didit: [
        {
            name: "apiKey",
            label: "API key",
            description: "From your application's API keys.",
            secret: true,
        },
        {
            name: "webhookSecret",
            label: "Webhook secret",
            description: webhookHelp("didit"),
            secret: true,
        },
        {
            name: "workflowId",
            label: "Workflow ID",
            placeholder: "00000000-0000-0000-0000-000000000000",
            description: "The workflow traders go through.",
            secret: false,
        },
    ],
};

type Keys = Record<string, string>;

const modeLabel = { live: "Live", test: "Test" } as const;

function emptyOf(p: KycCredentialProvider): Keys {
    return Object.fromEntries(fields[p].map((f) => [f.name, ""]));
}

function KeyField({
    control,
    def,
    provider,
}: {
    control: Control<Keys>;
    def: Field;
    provider: KycCredentialProvider;
}) {
    const { field, fieldState } = useController({ control, name: def.name });
    const id = `kyc-${provider}-${def.name}`;
    return (
        <FormItem className="sm:col-span-2">
            <FormLabel htmlFor={id}>{def.label}</FormLabel>
            <Input
                aria-invalid={fieldState.invalid || undefined}
                autoComplete="off"
                data-testid={id}
                id={id}
                placeholder={def.placeholder}
                type={def.secret ? "password" : "text"}
                {...field}
            />
            <FormDescription>{def.description}</FormDescription>
            <FormMessage>{fieldState.error?.message ?? null}</FormMessage>
        </FormItem>
    );
}

function ProviderKeys({ provider }: { provider: KycCredentialProvider }) {
    const qc = useQueryClient();
    const creds = useQuery({
        queryKey: listKycCredentialsQueryKey(),
        queryFn: () => listKycCredentials(),
    });
    const form = useForm<Keys>({
        resolver: zodResolver(kycKeysSchemas[provider] as never),
        defaultValues: emptyOf(provider),
    });
    const save = useMutation({
        mutationFn: (keys: Keys) =>
            replaceKycCredentials({
                path: { provider },
                body: keys as never,
            }),
        onSuccess: (data) => {
            qc.setQueryData(listKycCredentialsQueryKey(), data);
            form.reset(emptyOf(provider));
            toast.success(`${kycProviderLabel[provider]} keys saved`);
        },
    });
    const view = creds.data?.find((c) => c.provider === provider);
    const detail = view?.set
        ? [
              view.mode ? modeLabel[view.mode] : null,
              view.keyLast4 ? `key ending ${view.keyLast4}` : null,
          ]
              .filter(Boolean)
              .join(" ")
        : "Traders cannot verify with this provider until its keys are saved.";

    return (
        <Form {...form}>
            <form
                className="contents"
                data-testid={`kyc-keys-form-${provider}`}
                onSubmit={form.handleSubmit((keys) => save.mutate(keys))}
            >
                <p
                    className="flex items-center gap-2 text-sm sm:col-span-2"
                    data-testid="kyc-keys-status"
                >
                    <StatusBadge status={view?.set ? "active" : "pending"}>
                        {view?.set ? "Set" : "Not set"}
                    </StatusBadge>
                    <span className="text-muted-foreground">{detail}</span>
                </p>
                {fields[provider].map((f) => (
                    <KeyField
                        control={form.control}
                        def={f}
                        key={f.name}
                        provider={provider}
                    />
                ))}
                <div className="flex items-center gap-3 sm:col-span-2">
                    <Button
                        data-testid="kyc-keys-save"
                        disabled={save.isPending}
                        type="submit"
                    >
                        {view?.set ? "Replace keys" : "Save keys"}
                    </Button>
                    <FormMessage>
                        {save.error
                            ? errorMessage(save.error, "Save failed")
                            : null}
                    </FormMessage>
                </div>
            </form>
        </Form>
    );
}

/** KYC provider keys: write-only. Reads show whether they are set and the last 4. */
export function KycKeys({
    initial = "stripe",
}: {
    initial?: KycCredentialProvider;
}) {
    const [provider, setProvider] = useState<KycCredentialProvider>(initial);
    const pick = useCallback(
        (v: unknown) => setProvider(v as KycCredentialProvider),
        []
    );
    return (
        <SettingsSection
            description="Keys for the identity provider traders verify with. Save them, then choose the provider under Modules, KYC."
            title="KYC keys"
        >
            <FormItem className="sm:col-span-2">
                <FormLabel htmlFor="kyc-keys-provider">Provider</FormLabel>
                <Select onValueChange={pick} value={provider}>
                    <SelectTrigger
                        className="w-full"
                        data-testid="kyc-keys-provider"
                        id="kyc-keys-provider"
                    >
                        <SelectValue>
                            {(v: KycCredentialProvider) => kycProviderLabel[v]}
                        </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                        {kycCredentialProviders.map((p) => (
                            <SelectItem key={p} value={p}>
                                {kycProviderLabel[p]}
                            </SelectItem>
                        ))}
                    </SelectContent>
                </Select>
            </FormItem>
            <ProviderKeys key={provider} provider={provider} />
        </SettingsSection>
    );
}
