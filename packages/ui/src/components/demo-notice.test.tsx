// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it as test } from "vitest";
import { DemoNotice } from "./demo-notice";

afterEach(cleanup);

test("shows the reset time, and the login when given", () => {
    render(
        <DemoNotice login={{ email: "demo@example.com", password: "pw" }} />
    );
    const note = screen.getByRole("note");
    expect(note.textContent).toContain("Demo: data resets daily at 03:00 UTC");
    expect(note.textContent).toContain("demo@example.com");
    expect(note.textContent).toContain("pw");
});

test("shows only the reset time without a login", () => {
    render(<DemoNotice />);
    expect(screen.getByRole("note").textContent).toBe(
        "Demo: data resets daily at 03:00 UTC"
    );
});
