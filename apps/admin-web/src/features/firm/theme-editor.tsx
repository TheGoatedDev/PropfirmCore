import type { BrandToken, ThemeMode } from "@propfirmcore/contracts/brand";
import {
    checkContrast,
    contrastMessage,
    formatRatio,
} from "@propfirmcore/contracts/brand";
import { Badge } from "@propfirmcore/ui/components/badge";
import { Button } from "@propfirmcore/ui/components/button";
import {
    FormField,
    FormItem,
    FormLabel,
    FormMessage,
} from "@propfirmcore/ui/components/form";
import { Input } from "@propfirmcore/ui/components/input";
import { cn } from "@propfirmcore/ui/lib/utils";
import { Check, X } from "lucide-react";
import type { CSSProperties } from "react";
import { useState } from "react";
import { useFormContext } from "react-hook-form";
import type { BrandForm } from "@/features/firm/branding-model.ts";
import {
    asHex,
    fromForm,
    themeValues,
} from "@/features/firm/branding-model.ts";
import { ColorField } from "@/features/firm/color-field.tsx";

const groups: { title: string; tokens: BrandToken[] }[] = [
    {
        title: "Page",
        tokens: [
            "background",
            "foreground",
            "card",
            "card-foreground",
            "popover",
            "popover-foreground",
        ],
    },
    {
        title: "Actions",
        tokens: [
            "primary",
            "primary-foreground",
            "brand",
            "brand-foreground",
            "secondary",
            "secondary-foreground",
            "accent",
            "accent-foreground",
        ],
    },
    {
        title: "Quiet",
        tokens: ["muted", "muted-foreground", "border", "input", "ring"],
    },
];

const label = (t: string) =>
    t.charAt(0).toUpperCase() + t.slice(1).replace("-", " ");

/** Token pickers for one mode at a time, with contrast and a live preview. */
export function ThemeEditor() {
    const form = useFormContext<BrandForm>();
    const [mode, setMode] = useState<ThemeMode>("light");
    const brand = fromForm(form.watch());
    const values = themeValues(brand, mode);
    const results = checkContrast(brand).filter((r) => r.mode === mode);

    return (
        <div className="grid gap-6">
            <fieldset
                aria-label="Mode to edit"
                className="flex w-fit gap-1 rounded-lg border p-1"
            >
                {(["light", "dark"] as const).map((m) => (
                    <Button
                        aria-pressed={mode === m}
                        data-testid={`theme-mode-${m}`}
                        key={m}
                        onClick={() => setMode(m)}
                        size="sm"
                        type="button"
                        variant={mode === m ? "secondary" : "ghost"}
                    >
                        {m === "light" ? "Light" : "Dark"}
                    </Button>
                ))}
            </fieldset>

            <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,20rem)]">
                <div className="grid gap-6">
                    {groups.map((g) => (
                        <fieldset className="grid gap-3" key={g.title}>
                            <legend className="mb-1 text-sm font-medium">
                                {g.title}
                            </legend>
                            <div className="grid gap-3 sm:grid-cols-2">
                                {g.tokens.map((t) => (
                                    <FormField
                                        control={form.control}
                                        key={`${mode}-${t}`}
                                        name={`tokens.${mode}.${t}`}
                                        render={({ field, fieldState }) => (
                                            <FormItem>
                                                <FormLabel
                                                    htmlFor={`token-${mode}-${t}`}
                                                >
                                                    {label(t)}
                                                </FormLabel>
                                                <ColorField
                                                    id={`token-${mode}-${t}`}
                                                    invalid={fieldState.invalid}
                                                    onBlur={field.onBlur}
                                                    onChange={(v) =>
                                                        form.setValue(
                                                            `tokens.${mode}.${t}`,
                                                            v,
                                                            {
                                                                shouldDirty: true,
                                                                shouldValidate: true,
                                                            }
                                                        )
                                                    }
                                                    placeholder={
                                                        asHex(values[t]) ??
                                                        "Default"
                                                    }
                                                    testId={`token-${mode}-${t}`}
                                                    value={field.value}
                                                />
                                                <FormMessage>
                                                    {fieldState.error?.message}
                                                </FormMessage>
                                            </FormItem>
                                        )}
                                    />
                                ))}
                            </div>
                        </fieldset>
                    ))}
                    <FormField
                        control={form.control}
                        name="radius"
                        render={({ field, fieldState }) => (
                            <FormItem className="max-w-48">
                                <FormLabel htmlFor="brand-radius">
                                    Corner radius (rem)
                                </FormLabel>
                                <Input
                                    aria-invalid={
                                        fieldState.invalid || undefined
                                    }
                                    data-testid="brand-radius"
                                    id="brand-radius"
                                    inputMode="decimal"
                                    placeholder="0.625"
                                    {...field}
                                />
                                <FormMessage>
                                    {fieldState.error?.message}
                                </FormMessage>
                            </FormItem>
                        )}
                    />
                </div>

                <div className="grid content-start gap-4">
                    <Preview mode={mode} values={values} />
                    <ul
                        aria-label="Contrast"
                        className="grid gap-1 text-sm"
                        data-testid="contrast-list"
                    >
                        {results.map((r) => (
                            <li
                                className="flex items-center gap-2"
                                data-pass={r.pass}
                                data-testid={`contrast-${r.fg}-on-${r.bg}`}
                                key={`${r.bg}-${r.fg}`}
                                title={contrastMessage(r)}
                            >
                                {r.pass ? (
                                    <Check
                                        aria-hidden
                                        className="text-success size-4 shrink-0"
                                    />
                                ) : (
                                    <X
                                        aria-hidden
                                        className="text-destructive size-4 shrink-0"
                                    />
                                )}
                                <span className="min-w-0 flex-1 truncate">
                                    {label(r.fg)} on {r.bg}
                                </span>
                                <span
                                    className={cn(
                                        "font-mono tabular-nums",
                                        !r.pass && "text-destructive"
                                    )}
                                >
                                    {formatRatio(r.ratio)}:1
                                </span>
                                <span className="sr-only">
                                    {r.pass
                                        ? "passes"
                                        : `fails, needs ${r.min}:1`}
                                </span>
                            </li>
                        ))}
                    </ul>
                </div>
            </div>
        </div>
    );
}

/** Real components under the theme being edited, whatever mode this page is in. */
function Preview({
    mode,
    values,
}: {
    mode: ThemeMode;
    values: Record<string, string>;
}) {
    const style = {
        colorScheme: mode,
        ...Object.fromEntries(
            Object.entries(values).map(([k, v]) => [`--${k}`, v])
        ),
    } as CSSProperties;
    return (
        <figure className="grid gap-2">
            <figcaption className="text-sm font-medium">
                Preview, {mode} mode
            </figcaption>
            <div
                className="border-border bg-background text-foreground grid gap-3 rounded-lg border p-4"
                data-testid="theme-preview"
                inert
                style={style}
            >
                <div className="flex items-center gap-2">
                    <span className="bg-brand size-6 rounded-md" />
                    <span className="font-semibold">Account 4021</span>
                    <Badge className="ml-auto">Active</Badge>
                </div>
                <p className="text-muted-foreground text-sm">
                    Equity 51,240.00 · 2 of 4 trading days
                </p>
                <Input placeholder="Amount" readOnly />
                <div className="flex flex-wrap gap-2">
                    <Button type="button">Request payout</Button>
                    <Button type="button" variant="secondary">
                        Details
                    </Button>
                    <Button type="button" variant="outline">
                        Rules
                    </Button>
                </div>
            </div>
        </figure>
    );
}
