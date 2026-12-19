import { zodResolver } from "@hookform/resolvers/zod";
import {
    assetUrlSchema,
    type Brand,
    brandSchema,
    colorModes,
    deriveTokens,
    hexSchema,
    refineBrand,
} from "@propfirmcore/contracts/brand";
import {
    type Choice,
    ChoiceGroup,
} from "@propfirmcore/ui/components/choice-group";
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
import { z } from "zod";
import { ColorField } from "@/features/firm/color-field.tsx";
import { useCan } from "@/hooks/use-access.ts";

const text = [
    "logoUrl",
    "logoDarkUrl",
    "faviconUrl",
    "supportEmail",
    "color",
] as const;
type TextField = Exclude<(typeof text)[number], "color">;

/** Blank inputs mean "unset", so each text field also takes "". */
const blank = z.literal("");
const formSchema = brandSchema.extend({
    logoUrl: z.union([blank, assetUrlSchema]),
    logoDarkUrl: z.union([blank, assetUrlSchema]),
    faviconUrl: z.union([blank, assetUrlSchema]),
    supportEmail: z.union([blank, z.email()]),
    color: z.union([blank, hexSchema]),
    defaultMode: z.enum(colorModes),
});
// Contrast is checked on what would be saved, so errors match the server's.
const checkedSchema = formSchema.superRefine((v, ctx) =>
    refineBrand(fromForm(v), ctx),
);
type BrandForm = z.infer<typeof formSchema>;

const modeChoices: Choice[] = [
    {
        value: "system",
        label: "System",
        description: "Follow each visitor's device setting.",
    },
    { value: "light", label: "Light", description: "Start in light mode." },
    { value: "dark", label: "Dark", description: "Start in dark mode." },
];

function toForm(brand: Brand): BrandForm {
    return {
        ...brand,
        ...Object.fromEntries(text.map((k) => [k, brand[k] ?? ""])),
    } as BrandForm;
}

export function fromForm(values: BrandForm): Brand {
    const out: Record<string, unknown> = { ...values };
    for (const k of text) if (!values[k]) delete out[k];
    return out as Brand;
}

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
        resolver: zodResolver(checkedSchema),
        defaultValues: initial,
        values: initial,
        mode: "onTouched",
    });

    return (
        <Form {...form}>
            <form
                noValidate
                onSubmit={form.handleSubmit((v) => onSave(fromForm(v)))}
                className="pb-4"
            >
                <SettingsSection
                    title="Identity"
                    description={`What traders see for ${name}. The name is set on the Firm page.`}
                >
                    {fields.map((f) => (
                        <FormField
                            key={f.name}
                            control={form.control}
                            name={f.name}
                            render={({ field, fieldState }) => (
                                <FormItem>
                                    <FormLabel htmlFor={`brand-${f.name}`}>
                                        {f.label}
                                    </FormLabel>
                                    <Input
                                        id={`brand-${f.name}`}
                                        data-testid={`brand-${f.name}`}
                                        type={f.type ?? "url"}
                                        aria-invalid={
                                            fieldState.invalid || undefined
                                        }
                                        aria-describedby={`brand-${f.name}-desc`}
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
                    title="Colour"
                    description="Buttons, links and brand spots in both apps. Dark mode gets a lighter shade of the same hue."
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
                                    id="brand-color"
                                    testId="brand-color"
                                    value={field.value}
                                    onChange={(v) =>
                                        form.setValue("color", v, {
                                            shouldDirty: true,
                                            shouldValidate: true,
                                        })
                                    }
                                    onBlur={field.onBlur}
                                    invalid={fieldState.invalid}
                                    describedBy="brand-color-desc"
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
                                    data-testid="brand-mode"
                                    className="sm:grid-cols-3"
                                    choices={modeChoices}
                                    value={field.value}
                                    onValueChange={field.onChange}
                                />
                                <FormDescription>
                                    A visitor's own pick with the mode toggle
                                    wins.
                                </FormDescription>
                            </FormItem>
                        )}
                    />
                </SettingsSection>

                {can("firm", "write") && (
                    <SaveBar
                        dirty={form.formState.isDirty}
                        saving={saving}
                        onDiscard={() => form.reset(initial)}
                        testId="brand-save"
                    />
                )}
            </form>
        </Form>
    );
}
