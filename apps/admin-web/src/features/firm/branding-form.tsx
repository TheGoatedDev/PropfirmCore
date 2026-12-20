import { zodResolver } from "@hookform/resolvers/zod";
import type { Brand, FirmBrand } from "@propfirmcore/contracts/brand";
import {
    defaultTokens,
    deriveTokens,
    hexSchema,
} from "@propfirmcore/contracts/brand";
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
import { Switch } from "@propfirmcore/ui/components/switch";
import { useCallback } from "react";
import type { ControllerProps } from "react-hook-form";
import { useForm } from "react-hook-form";
import type { BrandForm } from "@/features/firm/branding-model.ts";
import {
    asHex,
    brandFormSchema,
    fromForm,
    identityOf,
    toForm,
} from "@/features/firm/branding-model.ts";
import { ColorField } from "@/features/firm/color-field.tsx";
import { ThemeEditor } from "@/features/firm/theme-editor.tsx";
import { useCan } from "@/hooks/use-access.ts";

type TextField = "logoUrl" | "logoDarkUrl" | "faviconUrl" | "supportEmail";

const modeChoices: Choice[] = [
    {
        value: "system",
        label: "System",
        description: "Follow each visitor's device setting.",
    },
    { value: "light", label: "Light", description: "Start in light mode." },
    { value: "dark", label: "Dark", description: "Start in dark mode." },
];

const fields: {
    name: TextField;
    label: string;
    description: string;
    type?: string;
}[] = [
    {
        name: "logoUrl",
        label: "Logo URL",
        description:
            "Shown in the sidebar and on sign-in. https:// or a /path.",
    },
    {
        name: "logoDarkUrl",
        label: "Dark logo URL",
        description: "Used in dark mode. Blank uses the logo.",
    },
    {
        name: "faviconUrl",
        label: "Favicon URL",
        description: "The browser tab icon.",
    },
    {
        name: "supportEmail",
        label: "Support email",
        description: "Shown under the sign-in form.",
        type: "email",
    },
];

type TextRender = ControllerProps<BrandForm, TextField>["render"];

// One stable render per text field, built once.
const renderText = Object.fromEntries(
    fields.map((f): [TextField, TextRender] => [
        f.name,
        ({ field, fieldState }) => (
            <FormItem>
                <FormLabel htmlFor={`brand-${f.name}`}>{f.label}</FormLabel>
                <Input
                    aria-describedby={`brand-${f.name}-desc`}
                    aria-invalid={fieldState.invalid || undefined}
                    data-testid={`brand-${f.name}`}
                    id={`brand-${f.name}`}
                    type={f.type ?? "url"}
                    {...field}
                />
                <FormDescription id={`brand-${f.name}-desc`}>
                    {f.description}
                </FormDescription>
                <FormMessage>{fieldState.error?.message}</FormMessage>
            </FormItem>
        ),
    ])
) as Record<TextField, TextRender>;

const renderMode: ControllerProps<BrandForm, "defaultMode">["render"] = ({
    field,
}) => (
    <FormItem className="sm:col-span-2">
        <FormLabel id="brand-mode-label">Default mode</FormLabel>
        <ChoiceGroup
            aria-labelledby="brand-mode-label"
            choices={modeChoices}
            className="sm:grid-cols-3"
            data-testid="brand-mode"
            onValueChange={field.onChange}
            value={field.value}
        />
        <FormDescription>
            A visitor's own pick with the mode toggle wins.
        </FormDescription>
    </FormItem>
);

const renderName: ControllerProps<BrandForm, "name">["render"] = ({
    field,
    fieldState,
}) => (
    <FormItem>
        <FormLabel htmlFor="brand-name">Name</FormLabel>
        <Input
            aria-describedby="brand-name-desc"
            aria-invalid={fieldState.invalid || undefined}
            data-testid="brand-name"
            id="brand-name"
            {...field}
        />
        <FormDescription id="brand-name-desc">
            What traders see. A name other than the Firm's shows "by" the Firm.
        </FormDescription>
        <FormMessage>{fieldState.error?.message}</FormMessage>
    </FormItem>
);

const renderHosts: ControllerProps<BrandForm, "hosts">["render"] = ({
    field,
    fieldState,
}) => (
    <FormItem>
        <FormLabel htmlFor="brand-hosts">Hosts</FormLabel>
        <Input
            aria-describedby="brand-hosts-desc"
            aria-invalid={fieldState.invalid || undefined}
            data-testid="brand-hosts"
            id="brand-hosts"
            placeholder="beta.example.com"
            {...field}
        />
        <FormDescription id="brand-hosts-desc">
            Comma separated. A host no Brand lists shows the first Brand.
        </FormDescription>
        <FormMessage>{fieldState.error?.message}</FormMessage>
    </FormItem>
);

const renderListed: ControllerProps<BrandForm, "listed">["render"] = ({
    field,
}) => (
    <div className="flex items-start justify-between gap-4 sm:col-span-2">
        <div className="space-y-0.5">
            <FormLabel htmlFor="brand-listed">Listed</FormLabel>
            <FormDescription id="brand-listed-desc">
                Linked from the footer of the Firm's other Brands.
            </FormDescription>
        </div>
        <Switch
            aria-describedby="brand-listed-desc"
            checked={field.value}
            data-testid="brand-listed"
            id="brand-listed"
            nativeButton
            onCheckedChange={field.onChange}
            render={<button type="button" />}
        />
    </div>
);

export function BrandingForm({
    brand,
    onSave,
    saving,
}: {
    brand: FirmBrand;
    onSave: (next: Brand & ReturnType<typeof identityOf>) => void;
    saving: boolean;
}) {
    const can = useCan();
    const initial = toForm(brand);
    const form = useForm<BrandForm>({
        resolver: zodResolver(brandFormSchema),
        defaultValues: initial,
        values: initial,
        mode: "onTouched",
    });
    const onColorChange = useCallback(
        (v: string) =>
            form.setValue("color", v, {
                shouldDirty: true,
                shouldValidate: true,
            }),
        [form]
    );
    const renderColor = useCallback<
        ControllerProps<BrandForm, "color">["render"]
    >(
        ({ field, fieldState }) => (
            <FormItem>
                <FormLabel htmlFor="brand-color">Brand colour</FormLabel>
                <ColorField
                    describedBy="brand-color-desc"
                    id="brand-color"
                    invalid={fieldState.invalid}
                    onBlur={field.onBlur}
                    onChange={onColorChange}
                    placeholder={asHex(defaultTokens.light.brand) ?? undefined}
                    testId="brand-color"
                    value={field.value}
                />
                <FormDescription id="brand-color-desc">
                    {field.value && hexSchema.safeParse(field.value).success
                        ? `Dark mode uses ${deriveTokens(field.value).dark.brand}.`
                        : "Blank keeps the shipped colours."}
                </FormDescription>
                <FormMessage data-testid="brand-color-error">
                    {fieldState.error?.message}
                </FormMessage>
            </FormItem>
        ),
        [onColorChange]
    );
    const discard = useCallback(() => form.reset(initial), [form, initial]);

    return (
        <Form {...form}>
            <form
                className="pb-4"
                noValidate
                onSubmit={form.handleSubmit((v) =>
                    onSave({ ...fromForm(v), ...identityOf(v) })
                )}
            >
                <SettingsSection
                    description="The name and hosts traders reach this Brand on."
                    title="Brand"
                >
                    <FormField
                        control={form.control}
                        name="name"
                        render={renderName}
                    />
                    <FormField
                        control={form.control}
                        name="hosts"
                        render={renderHosts}
                    />
                    <FormField
                        control={form.control}
                        name="listed"
                        render={renderListed}
                    />
                </SettingsSection>

                <SettingsSection
                    description="Logos, favicon and support email for this Brand."
                    title="Identity"
                >
                    {fields.map((f) => (
                        <FormField
                            control={form.control}
                            key={f.name}
                            name={f.name}
                            render={renderText[f.name]}
                        />
                    ))}
                </SettingsSection>

                <SettingsSection
                    description="Buttons, links and brand spots in both apps. Dark mode gets a lighter shade of the same hue."
                    title="Colour"
                >
                    <FormField
                        control={form.control}
                        name="color"
                        render={renderColor}
                    />
                    <FormField
                        control={form.control}
                        name="defaultMode"
                        render={renderMode}
                    />
                </SettingsSection>

                <SettingsSection
                    description="Override any surface colour for light or dark mode. Blank keeps the value shown. Status colours stay fixed so pass, fail, warn and flag read the same everywhere."
                    fields="grid content-start gap-4"
                    title="Theme"
                >
                    <ThemeEditor />
                </SettingsSection>

                {can("firm", "write") && (
                    <SaveBar
                        dirty={form.formState.isDirty}
                        onDiscard={discard}
                        saving={saving}
                        testId="brand-save"
                    />
                )}
            </form>
        </Form>
    );
}
