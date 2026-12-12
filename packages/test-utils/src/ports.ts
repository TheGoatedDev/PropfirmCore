/** Override when a dev server already holds a port. Int and e2e tests read the same vars. */
export const apiPort = process.env.TEST_API_PORT ?? "3000";
export const traderPort = process.env.TEST_TRADER_PORT ?? "5173";
export const adminPort = process.env.TEST_ADMIN_PORT ?? "5174";

export const apiUrl = `http://localhost:${apiPort}`;
export const traderUrl = `http://localhost:${traderPort}`;
export const adminUrl = `http://localhost:${adminPort}`;
