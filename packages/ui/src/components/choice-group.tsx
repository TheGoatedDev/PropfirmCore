import { Radio } from "@base-ui/react/radio";
import { RadioGroup } from "@base-ui/react/radio-group";

import { cn } from "@propfirmcore/ui/lib/utils";
import { useCallback } from "react";

export interface Choice {
    description?: string;
    label: string;
    value: string;
}

/**
 * Radio cards for a small set of options that each need a sentence of
 * explanation. Use `Select` when the options speak for themselves.
 */
function ChoiceGroup({
    choices,
    value,
    onValueChange,
    className,
    ...props
}: {
    choices: readonly Choice[];
    value: string;
    onValueChange: (value: string) => void;
    className?: string;
    "aria-labelledby"?: string;
    "data-testid"?: string;
}) {
    const handleValueChange = useCallback(
        (v: unknown) => onValueChange(String(v)),
        [onValueChange]
    );
    return (
        <RadioGroup
            className={cn("grid gap-2 sm:grid-cols-2", className)}
            onValueChange={handleValueChange}
            value={value}
            {...props}
        >
            {choices.map((c) => (
                <label
                    className="group border-input has-data-checked:border-brand has-data-checked:bg-brand/8 has-focus-visible:ring-ring/50 flex cursor-pointer gap-3 rounded-lg border p-3 text-sm transition-colors has-focus-visible:ring-3"
                    key={c.value}
                >
                    <Radio.Root
                        className="border-input data-checked:border-brand data-checked:bg-brand mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border outline-none"
                        data-testid={`choice-${c.value}`}
                        value={c.value}
                    >
                        <Radio.Indicator className="bg-brand-foreground size-1.5 rounded-full" />
                    </Radio.Root>
                    <span className="space-y-0.5">
                        <span className="block font-medium">{c.label}</span>
                        {c.description ? (
                            <span className="text-muted-foreground group-has-data-checked:text-foreground/75 block">
                                {c.description}
                            </span>
                        ) : null}
                    </span>
                </label>
            ))}
        </RadioGroup>
    );
}

export { ChoiceGroup };
