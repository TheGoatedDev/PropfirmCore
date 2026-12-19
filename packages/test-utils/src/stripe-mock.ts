import { GenericContainer } from "testcontainers";

/** stripe/stripe-mock: Stripe's API shapes, no state. Returns its base URL and a stop. */
export async function startStripeMock() {
    const c = await new GenericContainer("stripe/stripe-mock:v0.208.0")
        .withExposedPorts(12_111)
        .start();
    return {
        url: `http://${c.getHost()}:${c.getMappedPort(12_111)}`,
        stop: () => c.stop(),
    };
}
