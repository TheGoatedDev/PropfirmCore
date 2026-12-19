import { Button } from "@propfirmcore/ui/components/button";
import { Input } from "@propfirmcore/ui/components/input";
import { X } from "lucide-react";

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
    const swatch = /^#[0-9a-f]{6}$/i.test(value)
        ? value
        : /^#[0-9a-f]{6}$/i.test(placeholder ?? "")
          ? (placeholder as string)
          : "#000000";
    return (
        <div className="flex items-center gap-2">
            <input
                type="color"
                aria-label="Pick colour"
                value={swatch.toLowerCase()}
                onChange={(e) => onChange(e.target.value)}
                onBlur={onBlur}
                className="size-9 shrink-0 cursor-pointer rounded-md border border-input bg-transparent p-0.5"
                data-testid={testId ? `${testId}-swatch` : undefined}
            />
            <Input
                id={id}
                value={value}
                onChange={(e) => onChange(e.target.value.trim())}
                onBlur={onBlur}
                placeholder={placeholder ?? "Default"}
                spellCheck={false}
                autoComplete="off"
                maxLength={7}
                className="font-mono"
                aria-invalid={invalid || undefined}
                aria-describedby={describedBy}
                data-testid={testId}
            />
            {value ? (
                <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label="Use default"
                    onClick={() => onChange("")}
                >
                    <X />
                </Button>
            ) : null}
        </div>
    );
}
