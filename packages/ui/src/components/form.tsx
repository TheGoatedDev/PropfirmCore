import { Label } from "@propfirmcore/ui/components/label";
import { cn } from "@propfirmcore/ui/lib/utils";
import type { ComponentProps } from "react";
import type { ControllerProps, FieldPath, FieldValues } from "react-hook-form";
import { Controller, FormProvider } from "react-hook-form";

const Form = FormProvider;

function FormField<
    TFieldValues extends FieldValues = FieldValues,
    TName extends FieldPath<TFieldValues> = FieldPath<TFieldValues>,
>(props: ControllerProps<TFieldValues, TName>) {
    return <Controller {...props} />;
}

function FormItem({ className, ...props }: ComponentProps<"div">) {
    return <div className={cn("space-y-1", className)} {...props} />;
}

function FormLabel({ className, ...props }: ComponentProps<"label">) {
    return <Label className={className} {...props} />;
}

function FormDescription({ className, ...props }: ComponentProps<"p">) {
    return (
        <p
            className={cn("text-muted-foreground text-sm", className)}
            {...props}
        />
    );
}

function FormMessage({ className, children, ...props }: ComponentProps<"p">) {
    if (!children) {
        return null;
    }
    return (
        <p
            className={cn("text-destructive text-sm", className)}
            role="alert"
            {...props}
        >
            {children}
        </p>
    );
}

export { Form, FormDescription, FormField, FormItem, FormLabel, FormMessage };
