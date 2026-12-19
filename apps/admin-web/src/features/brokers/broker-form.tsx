import { zodResolver } from "@hookform/resolvers/zod";
import type { BrokerWrite } from "@propfirmcore/contracts/firm";
import { brokerWriteSchema, refineBroker } from "@propfirmcore/contracts/firm";
import type { Choice } from "@propfirmcore/ui/components/choice-group";
import { ChoiceGroup } from "@propfirmcore/ui/components/choice-group";
import {
    Form,
    FormDescription,
    FormField,
    FormItem,
    FormLabel,
    FormMessage,
} from "@propfirmcore/ui/components/form";
import { Input } from "@propfirmcore/ui/components/input";
import { SaveBar, SettingsSection } from "@propfirmcore/ui/components/settings";
import { useForm } from "react-hook-form";
import type { z } from "zod";
import { useCan } from "@/hooks/use-access.ts";

export function emptyBroker(): BrokerWrite {
    return {
        name: "",
        bridge: { provider: "loopback" },
    };
}

const bridgeChoices: Choice[] = [
    {
        value: "loopback",
        label: "Loopback",
        description:
            "Runs inside this server. Provisions sim books with no outside broker.",
    },
    {
        value: "webhook",
        label: "Webhook",
        description:
            "Calls your bridge over HTTP to provision books, move sim, and freeze.",
    },
];

export function BrokerForm({
    broker,
    onSave,
    saving,
}: {
    broker: BrokerWrite;
    onSave: (next: BrokerWrite) => void;
    saving: boolean;
}) {
    const can = useCan();
    const form = useForm<
        z.input<typeof brokerWriteSchema>,
        unknown,
        BrokerWrite
    >({
        resolver: zodResolver(brokerWriteSchema.superRefine(refineBroker)),
        defaultValues: broker,
        values: broker,
        mode: "onTouched",
    });
    const locked = Boolean(broker.id);
    const webhook = form.watch("bridge.provider") === "webhook";

    return (
        <Form {...form}>
            <form noValidate onSubmit={form.handleSubmit((v) => onSave(v))}>
                <SettingsSection
                    description="How this broker appears to admins and to traders choosing where to trade."
                    title="Identity"
                >
                    {locked ? (
                        <FormItem>
                            <FormLabel htmlFor="broker-id">Broker ID</FormLabel>
                            <Input
                                aria-describedby="broker-id-desc"
                                className="bg-muted/50 text-muted-foreground"
                                data-testid="broker-id"
                                id="broker-id"
                                readOnly
                                value={broker.id ?? ""}
                            />
                            <FormDescription id="broker-id-desc">
                                Generated on create. It cannot change.
                            </FormDescription>
                        </FormItem>
                    ) : null}
                    <FormField
                        control={form.control}
                        name="name"
                        render={({ field, fieldState }) => (
                            <FormItem>
                                <FormLabel htmlFor="broker-name">
                                    Name
                                </FormLabel>
                                <Input
                                    aria-invalid={
                                        fieldState.invalid || undefined
                                    }
                                    data-testid="broker-name"
                                    id="broker-name"
                                    placeholder="e.g. Acme MT5"
                                    {...field}
                                />
                                <FormMessage>
                                    {fieldState.error
                                        ? "Name is required"
                                        : null}
                                </FormMessage>
                            </FormItem>
                        )}
                    />
                </SettingsSection>

                <SettingsSection
                    description="How the platform reaches the broker to open books and move sim. The trader picks a broker at purchase and keeps it."
                    title="Bridge"
                >
                    <FormField
                        control={form.control}
                        name="bridge.provider"
                        render={({ field }) => (
                            <FormItem className="sm:col-span-2">
                                <FormLabel id="bridge-label">
                                    Connection
                                </FormLabel>
                                <ChoiceGroup
                                    aria-labelledby="bridge-label"
                                    choices={bridgeChoices}
                                    data-testid="broker-bridge"
                                    onValueChange={field.onChange}
                                    value={field.value ?? "loopback"}
                                />
                            </FormItem>
                        )}
                    />
                    {webhook ? (
                        <FormField
                            control={form.control}
                            name="bridge.url"
                            render={({ field, fieldState }) => (
                                <FormItem className="sm:col-span-2">
                                    <FormLabel htmlFor="bridge-url">
                                        Bridge URL
                                    </FormLabel>
                                    <Input
                                        aria-invalid={
                                            fieldState.invalid || undefined
                                        }
                                        data-testid="broker-bridge-url"
                                        id="bridge-url"
                                        inputMode="url"
                                        onBlur={field.onBlur}
                                        onChange={(e) =>
                                            field.onChange(
                                                e.target.value || undefined
                                            )
                                        }
                                        placeholder="https://bridge.example.com"
                                        type="url"
                                        value={field.value ?? ""}
                                    />
                                    <FormMessage>
                                        {fieldState.error
                                            ? "Enter the bridge's full https:// URL."
                                            : null}
                                    </FormMessage>
                                </FormItem>
                            )}
                        />
                    ) : null}
                </SettingsSection>

                {can("firm", "write") && (
                    <SaveBar
                        dirty={form.formState.isDirty}
                        error={form.formState.errors.root?.message}
                        onDiscard={() => form.reset(broker)}
                        saveLabel={locked ? "Save changes" : "Create broker"}
                        saving={saving}
                        testId="broker-save"
                    />
                )}
            </form>
        </Form>
    );
}
