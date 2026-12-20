import { cn } from "@propfirmcore/ui/lib/utils";
import type * as React from "react";

// A titled block inside a page. The page title lives in the breadcrumb, so
// sections start at h2.
function PageSection({
    title,
    action,
    className,
    children,
    ...props
}: {
    title: React.ReactNode;
    action?: React.ReactNode;
} & React.ComponentProps<"section">) {
    return (
        <section className={cn("space-y-3", className)} {...props}>
            <div className="flex min-h-8 flex-wrap items-center justify-between gap-3">
                <h2 className="min-w-0 text-base font-medium break-words">
                    {title}
                </h2>
                {action}
            </div>
            {children}
        </section>
    );
}

function EmptyNote({ children, ...props }: React.ComponentProps<"p">) {
    return (
        <p className="text-muted-foreground text-sm" {...props}>
            {children}
        </p>
    );
}

export { EmptyNote, PageSection };
