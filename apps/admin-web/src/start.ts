import { requestEvent } from "@propfirmcore/telemetry";
import { createMiddleware, createStart } from "@tanstack/react-start";

// One wide event per server request: the instrumentation-http span.
const wideEvent = createMiddleware().server(({ next }) => requestEvent(next));

// Only the HTML shell renders on the server; pages render in the browser.
export const startInstance = createStart(() => ({
    defaultSsr: false,
    requestMiddleware: [wideEvent],
}));
