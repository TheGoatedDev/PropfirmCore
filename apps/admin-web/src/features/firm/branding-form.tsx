import { zodResolver } from "@hookform/resolvers/zod";
import type { Brand } from "@propfirmcore/contracts/brand";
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
import { useForm } from "react-hook-form";
import type { BrandForm } from "@/features/firm/branding-model.ts";
import {
    asHex,
    brandFormSchema,
    fromForm,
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

export function BrandingForm({
    name,
    brand,
    onSave,
    saving,
}: {
    name: string;
    brand: Brand;
    onSave: (next: Brand) => void;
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

    return (
        <Form {...form}>
            <form
                className="pb-4"
                noValidate
                onSubmit={form.handleSubmit((v) => onSave(fromForm(v)))}
            >
                <SettingsSection
                    description={`What traders see for ${name}. The name is set on the Firm page.`}
                    title="Identity"
                >
                    {fields.map((f) => (
                        <FormField
                            control={form.control}
                            key={f.name}
                            name={f.name}
                            render={({ field, fieldState }) => (
                                <FormItem>
                                    <FormLabel htmlFor={`brand-${f.name}`}>
                                        {f.label}
                                    </FormLabel>
                                    <Input
                                        aria-describedby={`brand-${f.name}-desc`}
                                        aria-invalid={
                                            fieldState.invalid || undefined
                                        }
                                        data-testid={`brand-${f.name}`}
                                        id={`brand-${f.name}`}
                                        type={f.type ?? "url"}
                                        {...field}
                                    />
                                    <FormDescription
                                        id={`brand-${f.name}-desc`}
                                    >
                                        {f.description}
                                    </FormDescription>
                                    <FormMessage>
                                        {fieldState.error?.message}
                                    </FormMessage>
                                </FormItem>
                            )}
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
                        render={({ field, fieldState }) => (
                            <FormItem>
                                <FormLabel htmlFor="brand-color">
                                    Brand colour
                                </FormLabel>
                                <ColorField
                                    describedBy="brand-color-desc"
                                    id="brand-color"
                                    invalid={fieldState.invalid}
                                    onBlur={field.onBlur}
                                    onChange={(v) =>
                                        form.setValue("color", v, {
                                            shouldDirty: true,
                                            shouldValidate: true,
                                        })
                                    }
                                    placeholder={
                                        asHex(defaultTokens.light.brand) ??
                                        undefined
                                    }
                                    testId="brand-color"
                                    value={field.value}
                                />
                                <FormDescription id="brand-color-desc">
                                    {field.value &&
                                    hexSchema.safeParse(field.value).success
                                        ? `Dark mode uses ${deriveTokens(field.value).dark.brand}.`
                                        : "Blank keeps the shipped colours."}
                                </FormDescription>
                                <FormMessage data-testid="brand-color-error">
                                    {fieldState.error?.message}
                                </FormMessage>
                            </FormItem>
                        )}
                    />
                    <FormField
                        control={form.control}
                        name="defaultMode"
                        render={({ field }) => (
                            <FormItem className="sm:col-span-2">
                                <FormLabel id="brand-mode-label">
                                    Default mode
                                </FormLabel>
                                <ChoiceGroup
                                    aria-labelledby="brand-mode-label"
                                    choices={modeChoices}
                                    className="sm:grid-cols-3"
                                    data-testid="brand-mode"
                                    onValueChange={field.onChange}
                                    value={field.value}
                                />
                                <FormDescription>
                                    A visitor's own pick with the mode toggle
                                    wins.
                                </FormDescription>
                            </FormItem>
                        )}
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
                        onDiscard={() => form.reset(initial)}
                        saving={saving}
                        testId="brand-save"
                    />
                )}
            </form>
        </Form>
    );
}
