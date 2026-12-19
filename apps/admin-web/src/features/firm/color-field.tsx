import { Button } from "@propfirmcore/ui/components/button";
import { Input } from "@propfirmcore/ui/components/input";
import { X } from "lucide-react";
import type { ChangeEvent } from "react";
import { useCallback } from "react";

const HEX_COLOR = /^#[0-9a-f]{6}$/iu;

function swatchFor(value: string, placeholder: string | undefined): string {
    if (HEX_COLOR.test(value)) {
        return value;
    }
    if (HEX_COLOR.test(placeholder ?? "")) {
        return placeholder as string;
    }
    return "#000000";
}

/**
 * A #rrggbb colour: swatch picker plus text, so it can be typed or pasted.
 * Blank means "use the default", shown as `placeholder`.
 */
export function ColorField({
    id,
    value,
    onChange,
    onBlur,
    placeholder,
    invalid,
    describedBy,
    testId,
}: {
    id: string;
    value: string;
    onChange: (value: string) => void;
    onBlur?: () => void;
    placeholder?: string;
    invalid?: boolean;
    describedBy?: string;
    testId?: string;
}) {
    const swatch = swatchFor(value, placeholder);
    const onPick = useCallback(
        (e: ChangeEvent<HTMLInputElement>) => onChange(e.target.value),
        [onChange]
    );
    const onType = useCallback(
        (e: ChangeEvent<HTMLInputElement>) => onChange(e.target.value.trim()),
        [onChange]
    );
    const onClear = useCallback(() => onChange(""), [onChange]);
    return (
        <div className="flex items-center gap-2">
            <input
                aria-label="Pick colour"
                className="border-input size-9 shrink-0 cursor-pointer rounded-md border bg-transparent p-0.5"
                data-testid={testId ? `${testId}-swatch` : undefined}
                onBlur={onBlur}
                onChange={onPick}
                type="color"
                value={swatch.toLowerCase()}
            />
            <Input
                aria-describedby={describedBy}
                aria-invalid={invalid || undefined}
                autoComplete="off"
                className="font-mono"
                data-testid={testId}
                id={id}
                maxLength={7}
                onBlur={onBlur}
                onChange={onType}
                placeholder={placeholder ?? "Default"}
                spellCheck={false}
                value={value}
            />
            {value ? (
                <Button
                    aria-label="Use default"
                    onClick={onClear}
                    size="icon"
                    type="button"
                    variant="ghost"
                >
                    <X />
                </Button>
            ) : null}
        </div>
    );
}
