import { zodResolver } from "@hookform/resolvers/zod";
import {
    errorMessage,
    listCheckoutCredentials,
    listCheckoutCredentialsQueryKey,
    replaceCheckoutCredentials,
} from "@propfirmcore/api-client";
import type { StripeCredentials } from "@propfirmcore/contracts/firm";
import { stripeCredentialsSchema } from "@propfirmcore/contracts/firm";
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
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ControllerProps } from "react-hook-form";
import { useForm } from "react-hook-form";

const empty: StripeCredentials = { secretKey: "", webhookSecret: "" };

const renderSecretKey: ControllerProps<
    StripeCredentials,
    "secretKey"
>["render"] = ({ field, fieldState }) => (
    <FormItem className="sm:col-span-2">
        <FormLabel htmlFor="stripe-secret-key">Secret key</FormLabel>
        <Input
            aria-invalid={fieldState.invalid || undefined}
            autoComplete="off"
            data-testid="stripe-secret-key"
            id="stripe-secret-key"
            placeholder="sk_live_…"
            type="password"
            {...field}
        />
        <FormDescription>
            A secret or restricted key from Developers, API keys.
        </FormDescription>
        <FormMessage>
            {fieldState.error ? "Starts with sk_ or rk_." : null}
        </FormMessage>
    </FormItem>
);

const renderWebhookSecret: ControllerProps<
    StripeCredentials,
    "webhookSecret"
>["render"] = ({ field, fieldState }) => (
    <FormItem className="sm:col-span-2">
        <FormLabel htmlFor="stripe-webhook-secret">
            Webhook signing secret
        </FormLabel>
        <Input
            aria-invalid={fieldState.invalid || undefined}
            autoComplete="off"
            data-testid="stripe-webhook-secret"
            id="stripe-webhook-secret"
            placeholder="whsec_…"
            type="password"
            {...field}
        />
        <FormDescription>
            From the webhook endpoint that points at
            /v1/payment-webhooks/stripe.
        </FormDescription>
        <FormMessage>
            {fieldState.error ? "Starts with whsec_." : null}
        </FormMessage>
    </FormItem>
);

/** Stripe keys: write-only. Reads show whether they are set and the last 4. */
export function CheckoutKeys() {
    const qc = useQueryClient();
    const creds = useQuery({
        queryKey: listCheckoutCredentialsQueryKey(),
        queryFn: () => listCheckoutCredentials(),
    });
    const form = useForm<StripeCredentials>({
        resolver: zodResolver(stripeCredentialsSchema),
        defaultValues: empty,
    });
    const save = useMutation({
        mutationFn: (keys: StripeCredentials) =>
            replaceCheckoutCredentials({
                path: { provider: "stripe" },
                body: keys,
            }),
        onSuccess: (data) => {
            qc.setQueryData(listCheckoutCredentialsQueryKey(), data);
            form.reset(empty);
            toast.success("Stripe keys saved");
        },
    });
    const stripe = creds.data?.find((c) => c.provider === "stripe");
    const status = stripe?.set
        ? `${stripe.mode === "live" ? "Live" : "Test"} key ending ${stripe.secretKeyLast4}`
        : "Card payments stay off until both keys are saved.";

    return (
        <Form {...form}>
            <form
                data-testid="stripe-keys-form"
                onSubmit={form.handleSubmit((keys) => save.mutate(keys))}
            >
                <SettingsSection
                    description="Card payments through Stripe Checkout. Set the keys, then choose Stripe as the provider above."
                    title="Stripe keys"
                >
                    <p
                        className="flex items-center gap-2 text-sm sm:col-span-2"
                        data-testid="stripe-keys-status"
                    >
                        <StatusBadge
                            status={stripe?.set ? "active" : "pending"}
                        >
                            {stripe?.set ? "Set" : "Not set"}
                        </StatusBadge>
                        <span className="text-muted-foreground">{status}</span>
                    </p>
                    <FormField
                        control={form.control}
                        name="secretKey"
                        render={renderSecretKey}
                    />
                    <FormField
                        control={form.control}
                        name="webhookSecret"
                        render={renderWebhookSecret}
                    />
                    <div className="flex items-center gap-3 sm:col-span-2">
                        <Button
                            data-testid="stripe-keys-save"
                            disabled={save.isPending}
                            type="submit"
                        >
                            {stripe?.set ? "Replace keys" : "Save keys"}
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
