import { zodResolver } from "@hookform/resolvers/zod";
import type { FirmConfig, FirmSettings } from "@propfirmcore/contracts/firm";
import {
    checkoutProviders,
    firmSettingsSchema,
    kycGates,
    onUncoverablePolicies,
    refineFirmSettings,
} from "@propfirmcore/contracts/firm";
import type { KycProvider } from "@propfirmcore/contracts/kyc";
import { kycProviders } from "@propfirmcore/contracts/kyc";
import type { Choice } from "@propfirmcore/ui/components/choice-group";
import { ChoiceGroup } from "@propfirmcore/ui/components/choice-group";
import type { ComboboxOption } from "@propfirmcore/ui/components/combobox";
import { Combobox } from "@propfirmcore/ui/components/combobox";
import {
    Form,
    FormDescription,
    FormField,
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
import { SaveBar, SettingsSection } from "@propfirmcore/ui/components/settings";
import { Switch } from "@propfirmcore/ui/components/switch";
import { formatEnum } from "@propfirmcore/ui/lib/format";
import { kycProviderLabel } from "@propfirmcore/ui/lib/kyc";
import type { ChangeEvent, ComponentProps } from "react";
import { useCallback, useMemo } from "react";
import type { ControllerProps } from "react-hook-form";
import { useForm } from "react-hook-form";
import { NumberInput, PercentInput } from "@/features/firm/product-form.tsx";
import { useCan } from "@/hooks/use-access.ts";

function utcOffset(tz: string): string {
    const part = new Intl.DateTimeFormat("en-US", {
        timeZone: tz,
        timeZoneName: "shortOffset",
    })
        .formatToParts(new Date())
        .find((p) => p.type === "timeZoneName")?.value;
    return (part ?? "GMT").replace("GMT", "UTC").replace("-", "−");
}

const timeZones: ComboboxOption[] = [
    "UTC",
    ...Intl.supportedValuesOf("timeZone"),
].map((tz) => ({
    value: tz,
    label: tz.replaceAll("_", " "),
    hint: utcOffset(tz),
}));

const currencyNames = new Intl.DisplayNames(["en"], { type: "currency" });
const currencies: ComboboxOption[] = Intl.supportedValuesOf("currency").map(
    (code) => ({
        value: code.toLowerCase(),
        label: currencyNames.of(code) ?? code,
        hint: code,
    })
);

const providerHelp: Record<(typeof checkoutProviders)[number], string> = {
    manual: "An admin marks each payment paid from the Payments page.",
    stripe: "Traders pay by card on Stripe Checkout. Needs the Stripe keys below.",
};

const uncoverableChoices: Choice[] = onUncoverablePolicies.map((p) => ({
    value: p,
    label: formatEnum(p),
    description:
        p === "failApprove"
            ? "Approving fails and the payout stays pending."
            : "The payout is rejected with reason Uncoverable.",
}));

interface RailChoice {
    label: string;
    value: string;
}
const byHand: RailChoice = { value: "manual", label: "By hand (CSV export)" };
const webhookChoice: RailChoice = { value: "webhook", label: "Signed webhook" };
const bankRails: RailChoice[] = [
    byHand,
    webhookChoice,
    { value: "wise", label: "Wise" },
];
const cryptoRails: RailChoice[] = [
    byHand,
    webhookChoice,
    { value: "usdc", label: "USDC (Circle)" },
];

function RailSelect<R extends string>({
    id,
    value,
    choices: railChoices,
    onChange,
}: {
    id: string;
    value: string | undefined;
    choices: RailChoice[];
    onChange: (v: R | undefined) => void;
}) {
    const onValueChange = useCallback(
        (v: string | null) =>
            onChange(!v || v === "manual" ? undefined : (v as R)),
        [onChange]
    );
    return (
        <Select onValueChange={onValueChange} value={value ?? "manual"}>
            <SelectTrigger className="w-full" data-testid={id} id={id}>
                <SelectValue>
                    {(v: string) =>
                        railChoices.find((c) => c.value === v)?.label ?? v
                    }
                </SelectValue>
            </SelectTrigger>
            <SelectContent>
                {railChoices.map((c) => (
                    <SelectItem key={c.value} value={c.value}>
                        {c.label}
                    </SelectItem>
                ))}
            </SelectContent>
        </Select>
    );
}

const renderBankRail: ControllerProps<
    FirmSettings,
    "payout.rails.bank"
>["render"] = ({ field }) => (
    <FormItem>
        <FormLabel htmlFor="rail-bank">Bank payouts</FormLabel>
        <RailSelect
            choices={bankRails}
            id="rail-bank"
            onChange={field.onChange}
            value={field.value}
        />
    </FormItem>
);

const renderCryptoRail: ControllerProps<
    FirmSettings,
    "payout.rails.crypto"
>["render"] = ({ field }) => (
    <FormItem>
        <FormLabel htmlFor="rail-crypto">Crypto payouts</FormLabel>
        <RailSelect
            choices={cryptoRails}
            id="rail-crypto"
            onChange={field.onChange}
            value={field.value}
        />
    </FormItem>
);

/** An optional text field: empty means unset, not "". */
function OptionalInput({
    value,
    onChange,
    ...props
}: Omit<ComponentProps<typeof Input>, "onChange" | "value"> & {
    value: string | undefined;
    onChange: (v: string | undefined) => void;
}) {
    const change = useCallback(
        (e: ChangeEvent<HTMLInputElement>) =>
            onChange(e.target.value || undefined),
        [onChange]
    );
    return <Input {...props} onChange={change} value={value ?? ""} />;
}

const renderWebhookUrl: ControllerProps<
    FirmSettings,
    "payout.webhookUrl"
>["render"] = ({ field, fieldState }) => (
    <FormItem className="sm:col-span-2">
        <FormLabel htmlFor="payout-webhook-url">Payer service URL</FormLabel>
        <OptionalInput
            aria-invalid={fieldState.invalid || undefined}
            data-testid="payout-webhook-url"
            id="payout-webhook-url"
            inputMode="url"
            placeholder="https://payer.example.com/payouts"
            {...field}
        />
        <FormDescription>
            Pay POSTs each payout here, signed. Your service calls back
            /v1/payout-webhooks/webhook with payout.sent or payout.failed.
        </FormDescription>
        <FormMessage>{fieldState.error?.message}</FormMessage>
    </FormItem>
);

const kycGateChoices: Choice[] = kycGates.map((g) => ({
    value: g,
    label: g === "payout" ? "Before payouts" : "Before funded",
    description:
        g === "payout"
            ? "Unverified traders cannot be sent cash."
            : "Unverified traders also cannot enter a funded phase.",
}));

function ModuleRow({
    id,
    label,
    description,
    checked,
    onCheckedChange,
    testId,
}: {
    id: string;
    label: string;
    description: string;
    checked: boolean;
    onCheckedChange: (v: boolean) => void;
    testId?: string;
}) {
    return (
        <div className="flex items-start justify-between gap-4 sm:col-span-2">
            <div className="space-y-0.5">
                <FormLabel htmlFor={id}>{label}</FormLabel>
                <FormDescription id={`${id}-desc`}>
                    {description}
                </FormDescription>
            </div>
            <Switch
                aria-describedby={`${id}-desc`}
                checked={checked}
                data-testid={testId}
                id={id}
                nativeButton
                onCheckedChange={onCheckedChange}
                render={<button type="button" />}
            />
        </div>
    );
}

/** A Combobox bound to a form field: a pick sets the value and marks it touched. */
function FieldCombobox({
    onChange,
    onBlur,
    ...props
}: Omit<ComponentProps<typeof Combobox>, "onValueChange"> & {
    onChange: (value: string) => void;
    onBlur: () => void;
}) {
    const onValueChange = useCallback(
        (v: string | null) => {
            onChange(v ?? "");
            onBlur();
        },
        [onChange, onBlur]
    );
    return <Combobox {...props} onValueChange={onValueChange} />;
}

const renderName: ControllerProps<FirmSettings, "name">["render"] = ({
    field,
    fieldState,
}) => (
    <FormItem>
        <FormLabel htmlFor="firm-name">Name</FormLabel>
        <Input
            aria-invalid={fieldState.invalid || undefined}
            autoComplete="organization"
            data-testid="firm-name"
            id="firm-name"
            maxLength={80}
            {...field}
        />
        <FormMessage>{fieldState.error?.message}</FormMessage>
    </FormItem>
);

const renderDailyCloseTz: ControllerProps<
    FirmSettings,
    "dailyClose.tz"
>["render"] = ({ field, fieldState }) => (
    <FormItem>
        <FormLabel htmlFor="tz">Timezone</FormLabel>
        <FieldCombobox
            data-testid="firm-tz"
            empty="No timezone matches."
            id="tz"
            invalid={fieldState.invalid}
            onBlur={field.onBlur}
            onChange={field.onChange}
            options={timeZones}
            placeholder="Search timezones"
            value={field.value}
        />
        <FormMessage>{fieldState.error?.message}</FormMessage>
    </FormItem>
);

const renderDailyCloseTime: ControllerProps<
    FirmSettings,
    "dailyClose.time"
>["render"] = ({ field, fieldState }) => (
    <FormItem>
        <FormLabel htmlFor="close-time">Daily close</FormLabel>
        <Input
            aria-invalid={fieldState.invalid || undefined}
            data-testid="firm-close-time"
            id="close-time"
            step={60}
            type="time"
            {...field}
        />
        <FormMessage>
            {fieldState.error ? "Use 24-hour HH:MM." : null}
        </FormMessage>
    </FormItem>
);

const renderCheckoutProvider: ControllerProps<
    FirmSettings,
    "checkout.provider"
>["render"] = ({ field }) => (
    <FormItem>
        <FormLabel htmlFor="checkout-provider">Provider</FormLabel>
        <Select onValueChange={field.onChange} value={field.value}>
            <SelectTrigger className="w-full" id="checkout-provider">
                <SelectValue>{formatEnum}</SelectValue>
            </SelectTrigger>
            <SelectContent>
                {checkoutProviders.map((p) => (
                    <SelectItem key={p} value={p}>
                        {formatEnum(p)}
                    </SelectItem>
                ))}
            </SelectContent>
        </Select>
        <FormDescription>{providerHelp[field.value]}</FormDescription>
    </FormItem>
);

const renderCheckoutCurrency: ControllerProps<
    FirmSettings,
    "checkout.currency"
>["render"] = ({ field, fieldState }) => (
    <FormItem>
        <FormLabel htmlFor="currency">Currency</FormLabel>
        <FieldCombobox
            data-testid="firm-currency"
            empty="No currency matches."
            id="currency"
            invalid={fieldState.invalid}
            onBlur={field.onBlur}
            onChange={field.onChange}
            options={currencies}
            placeholder="Search currencies"
            value={field.value.toLowerCase()}
        />
        <FormMessage>{fieldState.error?.message}</FormMessage>
    </FormItem>
);

const renderPayoutOnUncoverable: ControllerProps<
    FirmSettings,
    "payout.onUncoverable"
>["render"] = ({ field }) => (
    <FormItem className="sm:col-span-2">
        <FormLabel id="uncoverable-label">
            When a payout is uncoverable
        </FormLabel>
        <ChoiceGroup
            aria-labelledby="uncoverable-label"
            choices={uncoverableChoices}
            data-testid="firm-uncoverable"
            onValueChange={field.onChange}
            value={field.value}
        />
    </FormItem>
);

const renderModulesKycEnabled: ControllerProps<
    FirmSettings,
    "modules.kyc.enabled"
>["render"] = ({ field }) => (
    <ModuleRow
        checked={field.value}
        description="Require a verified identity before money moves. Admins can always mark a trader verified."
        id="mod-kyc"
        label="KYC"
        onCheckedChange={field.onChange}
        testId="modules-kyc-enabled"
    />
);

const renderModulesKycGate: ControllerProps<
    FirmSettings,
    "modules.kyc.gate"
>["render"] = ({ field }) => (
    <FormItem className="sm:col-span-2">
        <FormLabel id="kyc-gate-label">KYC gate</FormLabel>
        <ChoiceGroup
            aria-labelledby="kyc-gate-label"
            choices={kycGateChoices}
            data-testid="modules-kyc-gate"
            onValueChange={field.onChange}
            value={field.value}
        />
    </FormItem>
);

const kycProviderHelp: Record<KycProvider, string> = {
    manual: "Staff check documents off-platform and mark traders verified.",
    stripe: "Traders verify on Stripe Identity. Needs its keys in KYC keys below.",
    sumsub: "Traders verify on Sumsub. Needs its keys in KYC keys below.",
    veriff: "Traders verify on Veriff. Needs its keys in KYC keys below.",
    didit: "Traders verify on Didit. Needs its keys in KYC keys below.",
};

const renderModulesKycProvider: ControllerProps<
    FirmSettings,
    "modules.kyc.provider"
>["render"] = ({ field, fieldState }) => (
    <FormItem className="sm:col-span-2">
        <FormLabel htmlFor="kyc-provider">KYC provider</FormLabel>
        <Select onValueChange={field.onChange} value={field.value}>
            <SelectTrigger
                className="w-full"
                data-testid="modules-kyc-provider"
                id="kyc-provider"
            >
                <SelectValue>
                    {(v: KycProvider) => kycProviderLabel[v]}
                </SelectValue>
            </SelectTrigger>
            <SelectContent>
                {kycProviders.map((p) => (
                    <SelectItem key={p} value={p}>
                        {kycProviderLabel[p]}
                    </SelectItem>
                ))}
            </SelectContent>
        </Select>
        <FormDescription>{kycProviderHelp[field.value]}</FormDescription>
        <FormMessage>{fieldState.error?.message}</FormMessage>
    </FormItem>
);

const renderModulesAffiliates: ControllerProps<
    FirmSettings,
    "modules.affiliates"
>["render"] = ({ field }) => (
    <ModuleRow
        checked={field.value}
        description="Traders refer others with a code and earn Commission on their purchases."
        id="mod-affiliates"
        label="Affiliates"
        onCheckedChange={field.onChange}
    />
);

const renderAffiliatesRate: ControllerProps<
    FirmSettings,
    "affiliates.rate"
>["render"] = ({ field, fieldState }) => (
    <FormItem>
        <FormLabel htmlFor="affiliates-rate">Default commission rate</FormLabel>
        <PercentInput
            id="affiliates-rate"
            invalid={fieldState.invalid}
            onBlur={field.onBlur}
            onChange={field.onChange}
            value={field.value}
        />
        <FormDescription>
            Of each purchase. A product can override it.
        </FormDescription>
        <FormMessage>{fieldState.error ? "0–100%" : null}</FormMessage>
    </FormItem>
);

const renderAffiliatesCookieDays: ControllerProps<
    FirmSettings,
    "affiliates.cookieDays"
>["render"] = ({ field, fieldState }) => (
    <FormItem>
        <FormLabel htmlFor="affiliates-cookie-days">
            Referral link lasts
        </FormLabel>
        <NumberInput
            id="affiliates-cookie-days"
            invalid={fieldState.invalid}
            min={1}
            onBlur={field.onBlur}
            onChange={field.onChange}
            suffix="days"
            value={field.value}
        />
        <FormDescription>
            The first link a visitor opens counts if they sign up within this.
        </FormDescription>
        <FormMessage>{fieldState.error ? "1–365 days" : null}</FormMessage>
    </FormItem>
);

const renderAffiliatesWindowMonths: ControllerProps<
    FirmSettings,
    "affiliates.windowMonths"
>["render"] = ({ field, fieldState }) => (
    <FormItem>
        <FormLabel htmlFor="affiliates-window-months">
            Commission window
        </FormLabel>
        <NumberInput
            id="affiliates-window-months"
            invalid={fieldState.invalid}
            min={1}
            onBlur={field.onBlur}
            onChange={field.onChange}
            suffix="months"
            value={field.value}
        />
        <FormDescription>
            Purchases this long after sign-up earn Commission.
        </FormDescription>
        <FormMessage>{fieldState.error ? "1–120 months" : null}</FormMessage>
    </FormItem>
);

export function FirmSettingsForm({
    firm,
    onSave,
    saving,
}: {
    firm: FirmConfig;
    onSave: (next: FirmSettings) => void;
    saving: boolean;
}) {
    const can = useCan();
    const settings = useMemo(() => {
        const { brokers: _, products: __, ...rest } = firm;
        return rest;
    }, [firm]);
    const form = useForm<FirmSettings>({
        resolver: zodResolver(
            firmSettingsSchema.superRefine(refineFirmSettings)
        ),
        defaultValues: settings,
        values: settings,
        mode: "onTouched",
    });
    const dirty = form.formState.isDirty;
    const kycOn = form.watch("modules.kyc.enabled");
    const rails = form.watch("payout.rails");
    const webhookOn = rails?.bank === "webhook" || rails?.crypto === "webhook";
    const affiliatesOn = form.watch("modules.affiliates");
    const tz = form.watch("dailyClose.tz");
    const time = form.watch("dailyClose.time");
    const discard = useCallback(() => form.reset(settings), [form, settings]);

    return (
        <Form {...form}>
            <form
                className="pb-4"
                noValidate
                onSubmit={form.handleSubmit((v) => onSave(v))}
            >
                <SettingsSection
                    description="The firm traders see on every page."
                    title="Identity"
                >
                    <FormItem>
                        <FormLabel htmlFor="firm-id">Firm ID</FormLabel>
                        <Input
                            aria-describedby="firm-id-desc"
                            className="bg-muted/50 text-muted-foreground"
                            id="firm-id"
                            readOnly
                            value={settings.id}
                        />
                        <FormDescription id="firm-id-desc">
                            Set at install. It cannot change.
                        </FormDescription>
                    </FormItem>
                    <FormField
                        control={form.control}
                        name="name"
                        render={renderName}
                    />
                </SettingsSection>

                <SettingsSection
                    description="The daily close ends each trading day. Daily drawdown resets and trading days count from it."
                    title="Trading day"
                >
                    <FormField
                        control={form.control}
                        name="dailyClose.tz"
                        render={renderDailyCloseTz}
                    />
                    <FormField
                        control={form.control}
                        name="dailyClose.time"
                        render={renderDailyCloseTime}
                    />
                    {tz && time ? (
                        <p className="text-muted-foreground text-sm sm:col-span-2">
                            Trading days end at{" "}
                            <span className="text-foreground font-medium tabular-nums">
                                {time}
                            </span>{" "}
                            {tz.replaceAll("_", " ")} ({utcOffsetSafe(tz)}).
                        </p>
                    ) : null}
                </SettingsSection>

                <SettingsSection
                    description="How traders pay fees, and the currency payments are taken in."
                    title="Checkout"
                >
                    <FormField
                        control={form.control}
                        name="checkout.provider"
                        render={renderCheckoutProvider}
                    />
                    <FormField
                        control={form.control}
                        name="checkout.currency"
                        render={renderCheckoutCurrency}
                    />
                </SettingsSection>

                <SettingsSection
                    description="What approving does when the account can no longer cover the requested amount, and how cash reaches traders. A destination kind with no rail is paid by hand from the CSV export."
                    title="Payouts"
                >
                    <FormField
                        control={form.control}
                        name="payout.onUncoverable"
                        render={renderPayoutOnUncoverable}
                    />
                    <FormField
                        control={form.control}
                        name="payout.rails.bank"
                        render={renderBankRail}
                    />
                    <FormField
                        control={form.control}
                        name="payout.rails.crypto"
                        render={renderCryptoRail}
                    />
                    {webhookOn ? (
                        <FormField
                            control={form.control}
                            name="payout.webhookUrl"
                            render={renderWebhookUrl}
                        />
                    ) : null}
                </SettingsSection>

                <SettingsSection
                    description="Optional parts of the platform. Off by default."
                    title="Modules"
                >
                    <FormField
                        control={form.control}
                        name="modules.kyc.enabled"
                        render={renderModulesKycEnabled}
                    />
                    {kycOn ? (
                        <FormField
                            control={form.control}
                            name="modules.kyc.gate"
                            render={renderModulesKycGate}
                        />
                    ) : null}
                    {kycOn ? (
                        <FormField
                            control={form.control}
                            name="modules.kyc.provider"
                            render={renderModulesKycProvider}
                        />
                    ) : null}
                    <FormField
                        control={form.control}
                        name="modules.affiliates"
                        render={renderModulesAffiliates}
                    />
                    {affiliatesOn ? (
                        <>
                            <FormField
                                control={form.control}
                                name="affiliates.rate"
                                render={renderAffiliatesRate}
                            />
                            <FormField
                                control={form.control}
                                name="affiliates.cookieDays"
                                render={renderAffiliatesCookieDays}
                            />
                            <FormField
                                control={form.control}
                                name="affiliates.windowMonths"
                                render={renderAffiliatesWindowMonths}
                            />
                        </>
                    ) : null}
                </SettingsSection>

                {can("firm", "write") && (
                    <SaveBar
                        dirty={dirty}
                        error={form.formState.errors.root?.message}
                        onDiscard={discard}
                        saving={saving}
                        testId="firm-save"
                    />
                )}
            </form>
        </Form>
    );
}

function utcOffsetSafe(tz: string): string {
    try {
        return utcOffset(tz);
    } catch {
        return "unknown offset";
    }
}
