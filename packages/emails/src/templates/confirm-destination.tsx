// tsx compiles this from the API, whose tsconfig sets no JSX runtime.
/** @jsxRuntime automatic */
/** @jsxImportSource react */
import { Button, Heading, Text } from "react-email";
import type { EmailBrand } from "../layout.tsx";
import { fallbackColor, Layout } from "../layout.tsx";

export interface ConfirmDestinationProps {
    brand: EmailBrand;
    confirmUrl: string;
    /** Masked, such as "IBAN •• 1234" or "0x12…abcd". */
    destination: string;
    holdHours: number;
    traderName: string;
}

function ConfirmDestination({
    brand,
    confirmUrl,
    destination,
    holdHours,
    traderName,
}: ConfirmDestinationProps) {
    return (
        <Layout brand={brand} preview="Confirm your new payout destination">
            <Heading as="h1" style={{ fontSize: 20, margin: "0 0 16px" }}>
                Confirm your payout destination
            </Heading>
            <Text>Hi {traderName},</Text>
            <Text>
                You added <strong>{destination}</strong> as a payout
                destination. Confirm it to use it for payouts.
                {holdHours > 0
                    ? ` For your safety it can receive payouts ${holdHours} hours after you confirm.`
                    : ""}
            </Text>
            <Button
                href={confirmUrl}
                style={{
                    backgroundColor: brand.color ?? fallbackColor,
                    borderRadius: 6,
                    color: "#ffffff",
                    fontWeight: 600,
                    padding: "10px 16px",
                }}
            >
                Confirm destination
            </Button>
            <Text style={{ color: "#6b7280", fontSize: 13 }}>
                Did not add it? Do not confirm, and change your password. The
                link expires in 24 hours.
            </Text>
        </Layout>
    );
}

ConfirmDestination.PreviewProps = {
    brand: { firmName: "Acme Funding", color: "#2563eb" },
    confirmUrl:
        "https://trader.example.com/payout-destinations/confirm?token=abc",
    destination: "IBAN •• 1234",
    holdHours: 24,
    traderName: "Ann",
} satisfies ConfirmDestinationProps;

export default ConfirmDestination;
