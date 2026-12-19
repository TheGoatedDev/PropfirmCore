import { zodResolver } from "@hookform/resolvers/zod";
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
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ControllerProps } from "react-hook-form";
import { useForm } from "react-hook-form";
import { z } from "zod";

const webhookKeySchema = z.object({
    signingSecret: z.string().startsWith("whsec_"),
});
type WebhookKey = z.infer<typeof webhookKeySchema>;
const empty: WebhookKey = { signingSecret: "" };

const renderSigningSecret: ControllerProps<
    WebhookKey,
    "signingSecret"
>["render"] = ({ field, fieldState }) => (
    <FormItem className="sm:col-span-2">
        <FormLabel htmlFor="rail-webhook-secret">Signing secret</FormLabel>
        <Input
            aria-invalid={fieldState.invalid || undefined}
            autoComplete="off"
            data-testid="rail-webhook-secret"
            id="rail-webhook-secret"
            placeholder="whsec_…"
            type="password"
            {...field}
        />
        <FormDescription>
            A Standard Webhooks secret your payer service also holds. It signs
            our sends and verifies its callbacks.
        </FormDescription>
        <FormMessage>
            {fieldState.error ? "Starts with whsec_." : null}
        </FormMessage>
    </FormItem>
);

/** Payout rail secrets: write-only. Reads show whether set and the last 4. */
export function PayoutRailKeys() {
    const qc = useQueryClient();
    const creds = useQuery({
        queryKey: listPayoutRailCredentialsQueryKey(),
        queryFn: () => listPayoutRailCredentials(),
    });
    const form = useForm<WebhookKey>({
        resolver: zodResolver(webhookKeySchema),
        defaultValues: empty,
    });
    const save = useMutation({
        mutationFn: (body: WebhookKey) =>
            replacePayoutRailCredentials({ path: { rail: "webhook" }, body }),
        onSuccess: async () => {
            form.reset(empty);
            toast.success("Webhook rail secret saved");
            await qc.invalidateQueries({
                queryKey: listPayoutRailCredentialsQueryKey(),
            });
        },
    });
    const webhook = creds.data?.data.find((c) => c.rail === "webhook");

    return (
        <Form {...form}>
            <form
                data-testid="rail-keys-form"
                onSubmit={form.handleSubmit((body) => save.mutate(body))}
            >
                <SettingsSection
                    description="Save the secret first, then choose Signed webhook for a destination kind above."
                    title="Webhook rail secret"
                >
                    <p
                        className="flex items-center gap-2 text-sm sm:col-span-2"
                        data-testid="rail-keys-status"
                    >
                        <StatusBadge
                            status={webhook?.set ? "active" : "pending"}
                        >
                            {webhook?.set ? "Set" : "Not set"}
                        </StatusBadge>
                        <span className="text-muted-foreground">
                            {webhook?.set
                                ? `Secret ending ${webhook.last4 ?? "····"}`
                                : "The webhook rail stays off until a secret is saved."}
                        </span>
                    </p>
                    <FormField
                        control={form.control}
                        name="signingSecret"
                        render={renderSigningSecret}
                    />
                    <div className="flex items-center gap-3 sm:col-span-2">
                        <Button
                            data-testid="rail-keys-save"
                            disabled={save.isPending}
                            type="submit"
                        >
                            {webhook?.set ? "Replace secret" : "Save secret"}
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
