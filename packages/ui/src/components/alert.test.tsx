// @vitest-environment happy-dom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Alert, AlertDescription } from "./alert.tsx";

describe("Alert", () => {
    // Muted text on bg-warning-subtle measured 4.24:1 in light mode (axe, WCAG 1.4.3).
    it("warning gives its description full foreground, not muted", () => {
        render(
            <Alert data-testid="a" variant="warning">
                <AlertDescription>Body</AlertDescription>
            </Alert>
        );
        expect(screen.getByTestId("a").className).toContain(
            "*:data-[slot=alert-description]:text-foreground"
        );
    });
});
