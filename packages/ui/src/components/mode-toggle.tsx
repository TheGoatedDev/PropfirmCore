import { Moon, Sun } from "lucide-react";
import { useCallback } from "react";
import { Button } from "./button";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from "./dropdown-menu";
import { useTheme } from "./theme-provider";

export function ModeToggle() {
    const { setTheme } = useTheme();
    const setLight = useCallback(() => setTheme("light"), [setTheme]);
    const setDark = useCallback(() => setTheme("dark"), [setTheme]);
    const setSystem = useCallback(() => setTheme("system"), [setTheme]);

    return (
        <DropdownMenu>
            <DropdownMenuTrigger
                render={
                    <Button
                        className="relative"
                        data-testid="theme-toggle"
                        size="icon"
                        variant="outline"
                    />
                }
            >
                <Sun className="size-4 scale-100 rotate-0 transition-all dark:scale-0 dark:-rotate-90" />
                <Moon className="absolute size-4 scale-0 rotate-90 transition-all dark:scale-100 dark:rotate-0" />
                <span className="sr-only">Toggle theme</span>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
                <DropdownMenuItem data-testid="theme-light" onClick={setLight}>
                    Light
                </DropdownMenuItem>
                <DropdownMenuItem data-testid="theme-dark" onClick={setDark}>
                    Dark
                </DropdownMenuItem>
                <DropdownMenuItem
                    data-testid="theme-system"
                    onClick={setSystem}
                >
                    System
                </DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
