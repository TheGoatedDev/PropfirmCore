import { Switch as SwitchPrimitive } from "@base-ui/react/switch";

import { cn } from "@propfirmcore/ui/lib/utils";

function Switch({ className, ...props }: SwitchPrimitive.Root.Props) {
    return (
        <SwitchPrimitive.Root
            className={cn(
                "bg-input focus-visible:ring-ring/50 data-checked:bg-brand dark:bg-input/80 dark:data-checked:bg-brand inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border border-transparent p-0.5 transition-colors duration-150 outline-none focus-visible:ring-3 disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none",
                className
            )}
            data-slot="switch"
            {...props}
        >
            <SwitchPrimitive.Thumb className="bg-background size-4 rounded-full shadow-sm transition-transform duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] data-checked:translate-x-4 motion-reduce:transition-none" />
        </SwitchPrimitive.Root>
    );
}

export { Switch };
