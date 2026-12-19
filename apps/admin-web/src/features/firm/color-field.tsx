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
    const swatch = /^#[0-9a-f]{6}$/iu.test(value)
        ? value
        : /^#[0-9a-f]{6}$/iu.test(placeholder ?? "")
          ? (placeholder as string)
          : "#000000";
    return (
        <div className="flex items-center gap-2">
            <input
                aria-label="Pick colour"
                className="border-input size-9 shrink-0 cursor-pointer rounded-md border bg-transparent p-0.5"
                data-testid={testId ? `${testId}-swatch` : undefined}
                onBlur={onBlur}
                onChange={(e) => onChange(e.target.value)}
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
                onChange={(e) => onChange(e.target.value.trim())}
                placeholder={placeholder ?? "Default"}
                spellCheck={false}
                value={value}
            />
            {value ? (
                <Button
                    aria-label="Use default"
                    onClick={() => onChange("")}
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
