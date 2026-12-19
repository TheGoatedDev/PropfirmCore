import { createStart } from "@tanstack/react-start";

// Only the HTML shell renders on the server; pages render in the browser.
export const startInstance = createStart(() => ({ defaultSsr: false }));
