import { zodResolver } from "@hookform/resolvers/zod";
import {
    assetUrlSchema,
    type Brand,
    brandSchema,
} from "@propfirmcore/contracts/brand";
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
import { useCan } from "@/hooks/use-access.ts";

const text = ["logoUrl", "logoDarkUrl", "faviconUrl", "supportEmail"] as const;
type TextField = (typeof text)[number];

/** Blank inputs mean "unset", so each text field also takes "". */
const blank = z.literal("");
const formSchema = brandSchema.extend({
    logoUrl: z.union([blank, assetUrlSchema]),
    logoDarkUrl: z.union([blank, assetUrlSchema]),
    faviconUrl: z.union([blank, assetUrlSchema]),
    supportEmail: z.union([blank, z.email()]),
});
type BrandForm = z.infer<typeof formSchema>;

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
        resolver: zodResolver(formSchema),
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
