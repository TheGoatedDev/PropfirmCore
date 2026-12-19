import { Combobox as ComboboxPrimitive } from "@base-ui/react/combobox";
import { cn } from "@propfirmcore/ui/lib/utils";
import { Check, ChevronDown } from "lucide-react";
import type * as React from "react";
import { useCallback } from "react";

export interface ComboboxOption {
    /** Muted text on the right, e.g. a UTC offset. Also searchable. */
    hint?: string;
    label: string;
    value: string;
}

function matchesQuery(o: ComboboxOption, query: string) {
    const q = query.trim().toLowerCase();
    if (!q) {
        return true;
    }
    return [o.label, o.hint ?? "", o.value].some((t) =>
        t.toLowerCase().replaceAll("_", " ").includes(q)
    );
}

function isSameOption(a: ComboboxOption, b: ComboboxOption) {
    return a.value === b.value;
}

function optionLabel(o: ComboboxOption) {
    return o.label;
}

/**
 * Searchable single select over a fixed list. Use instead of `Select` when
 * the list is long (timezones, currencies).
 */
function Combobox({
    id,
    options,
    value,
    onValueChange,
    placeholder,
    empty = "No matches.",
    invalid,
    className,
    ...props
}: {
    id?: string;
    options: ComboboxOption[];
    value: string | null;
    onValueChange: (value: string | null) => void;
    placeholder?: string;
    empty?: string;
    invalid?: boolean;
    className?: string;
} & Pick<React.ComponentProps<"input">, "aria-describedby"> & {
        "data-testid"?: string;
    }) {
    const byValue = new Map(options.map((o) => [o.value, o]));
    const selected = value ? (byValue.get(value) ?? null) : null;
    const handleValueChange = useCallback(
        (next: ComboboxOption | null) => onValueChange(next?.value ?? null),
        [onValueChange]
    );
    return (
        <ComboboxPrimitive.Root
            filter={matchesQuery}
            isItemEqualToValue={isSameOption}
            items={options}
            itemToStringLabel={optionLabel}
            onValueChange={handleValueChange}
            value={selected}
        >
            <ComboboxPrimitive.InputGroup
                className={cn(
                    "border-input focus-within:border-ring focus-within:ring-ring/50 dark:bg-input/30 relative flex h-8 w-full items-center rounded-lg border bg-transparent transition-colors focus-within:ring-3",
                    invalid &&
                        "border-destructive ring-destructive/20 dark:border-destructive/50 ring-3",
                    className
                )}
            >
                <ComboboxPrimitive.Input
                    aria-invalid={invalid || undefined}
                    className="placeholder:text-muted-foreground h-full w-full min-w-0 rounded-lg bg-transparent pr-8 pl-2.5 text-base outline-none md:text-sm"
                    id={id}
                    placeholder={placeholder}
                    {...props}
                />
                <ComboboxPrimitive.Trigger
                    aria-label="Show options"
                    className="text-muted-foreground absolute right-0 flex h-full w-8 items-center justify-center"
                >
                    <ChevronDown className="size-4" />
                </ComboboxPrimitive.Trigger>
            </ComboboxPrimitive.InputGroup>
            <ComboboxPrimitive.Portal>
                <ComboboxPrimitive.Positioner
                    className="z-50 outline-none"
                    sideOffset={4}
                >
                    <ComboboxPrimitive.Popup className="bg-popover text-popover-foreground ring-foreground/10 w-(--anchor-width) max-w-(--available-width) origin-(--transform-origin) rounded-lg shadow-md ring-1 transition-[opacity,scale] duration-100 data-[ending-style]:scale-95 data-[ending-style]:opacity-0 data-[starting-style]:scale-95 data-[starting-style]:opacity-0 motion-reduce:transition-none">
                        <ComboboxPrimitive.Empty className="text-muted-foreground px-2.5 py-3 text-sm empty:hidden">
                            {empty}
                        </ComboboxPrimitive.Empty>
                        <ComboboxPrimitive.List className="max-h-[min(18rem,var(--available-height))] scroll-py-1 overflow-y-auto overscroll-contain p-1 outline-none data-empty:p-0">
                            {(o: ComboboxOption) => (
                                <ComboboxPrimitive.Item
                                    className="data-highlighted:bg-accent data-highlighted:text-accent-foreground grid cursor-default grid-cols-[1rem_1fr_auto] items-center gap-2 rounded-md px-1.5 py-1.5 text-sm outline-none select-none"
                                    key={o.value}
                                    value={o}
                                >
                                    <ComboboxPrimitive.ItemIndicator className="col-start-1">
                                        <Check className="size-4" />
                                    </ComboboxPrimitive.ItemIndicator>
                                    <span className="col-start-2 truncate">
                                        {o.label}
                                    </span>
                                    {o.hint ? (
                                        <span className="text-muted-foreground col-start-3 text-xs tabular-nums">
                                            {o.hint}
                                        </span>
                                    ) : null}
                                </ComboboxPrimitive.Item>
                            )}
                        </ComboboxPrimitive.List>
                    </ComboboxPrimitive.Popup>
                </ComboboxPrimitive.Positioner>
            </ComboboxPrimitive.Portal>
        </ComboboxPrimitive.Root>
    );
}

export { Combobox };
