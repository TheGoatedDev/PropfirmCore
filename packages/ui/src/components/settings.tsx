import { cn } from "@propfirmcore/ui/lib/utils";
import type { ReactNode } from "react";

import { Button } from "./button";
import { FormMessage } from "./form";

/**
 * One block of a settings page: a 15rem title column and a fields grid.
 * Sections divide with a hairline; the first has none.
 */
function SettingsSection({
    title,
    description,
    children,
    className,
    fields = "grid content-start gap-4 sm:grid-cols-2",
}: {
    title: string;
    description: ReactNode;
    children: ReactNode;
    className?: string;
    /** Classes for the fields column. Pass a stack for full-width content. */
    fields?: string;
}) {
    return (
        <section
            className={cn(
                "grid gap-x-10 gap-y-4 border-t py-6 first:border-t-0 first:pt-0 md:grid-cols-[minmax(0,15rem)_minmax(0,1fr)]",
                className
            )}
        >
            <div>
                <h2 className="text-base font-medium">{title}</h2>
                <p className="text-muted-foreground mt-1 text-sm">
                    {description}
                </p>
            </div>
            <div className={cn("max-w-2xl", fields)}>{children}</div>
        </section>
    );
}

/**
 * Sticky footer for a settings form. Save stays disabled until something
 * changes; Discard appears only when dirty.
 */
function SaveBar({
    dirty,
    saving,
    onDiscard,
    error,
    saveLabel = "Save changes",
    testId,
}: {
    dirty: boolean;
    saving: boolean;
    onDiscard: () => void;
    error?: string;
    saveLabel?: string;
    testId?: string;
}) {
    const label = saving ? "Saving…" : saveLabel;
    return (
        <div className="bg-background sticky bottom-0 -mx-6 mt-2 flex items-center justify-end gap-3 border-t px-6 py-3">
            <FormMessage className="mr-auto">{error}</FormMessage>
            <span aria-live="polite" className="text-muted-foreground text-sm">
                {dirty ? "Unsaved changes" : "All changes saved"}
            </span>
            {dirty ? (
                <Button
                    disabled={saving}
                    onClick={onDiscard}
                    type="button"
                    variant="ghost"
                >
                    Discard
                </Button>
            ) : null}
            <Button
                data-testid={testId}
                disabled={saving || !dirty}
                type="submit"
            >
                {label}
            </Button>
        </div>
    );
}

export { SaveBar, SettingsSection };
