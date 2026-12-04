import type {
    Broker,
    FirmConfig,
    OnUncoverable,
    Product,
} from "@propfirmcore/contracts/firm";

export function brokerOf(firm: FirmConfig, id: string): Broker | undefined {
    return firm.brokers.find((b) => b.id === id);
}

export function onUncoverableFor(
    firm: FirmConfig,
    product: Product,
): OnUncoverable {
    return product.payout?.onUncoverable ?? firm.payout.onUncoverable;
}
