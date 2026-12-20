// tsx compiles this from the API, whose tsconfig sets no JSX runtime.
/** @jsxRuntime automatic */
/** @jsxImportSource react */
import type { ReactNode } from "react";
import {
    Body,
    Container,
    Head,
    Hr,
    Html,
    Img,
    Preview,
    Section,
    Text,
} from "react-email";

/** The firm's brand, never PropfirmCore's: traders see only the firm. */
export interface EmailBrand {
    /** #rrggbb */
    color?: string;
    firmName: string;
    /** Absolute https URL; relative brand paths are resolved by the caller. */
    logoUrl?: string;
    supportEmail?: string;
}

export const fallbackColor = "#111827";

export function Layout({
    brand,
    preview,
    children,
}: {
    brand: EmailBrand;
    preview: string;
    children: ReactNode;
}) {
    return (
        <Html lang="en">
            <Head />
            <Preview>{preview}</Preview>
            <Body
                style={{
                    backgroundColor: "#f6f7f9",
                    fontFamily:
                        "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
                    margin: 0,
                    padding: "24px 0",
                }}
            >
                <Container
                    style={{
                        backgroundColor: "#ffffff",
                        borderRadius: 8,
                        maxWidth: 520,
                        padding: 32,
                    }}
                >
                    <Section style={{ marginBottom: 24 }}>
                        {brand.logoUrl ? (
                            <Img
                                alt={brand.firmName}
                                height={32}
                                src={brand.logoUrl}
                            />
                        ) : (
                            <Text
                                style={{
                                    color: brand.color ?? fallbackColor,
                                    fontSize: 18,
                                    fontWeight: 700,
                                    margin: 0,
                                }}
                            >
                                {brand.firmName}
                            </Text>
                        )}
                    </Section>
                    {children}
                    <Hr
                        style={{
                            borderColor: "#e5e7eb",
                            margin: "32px 0 16px",
                        }}
                    />
                    <Text style={{ color: "#6b7280", fontSize: 12, margin: 0 }}>
                        {brand.supportEmail
                            ? `Questions? Write to ${brand.supportEmail}.`
                            : `Sent by ${brand.firmName}.`}
                    </Text>
                </Container>
            </Body>
        </Html>
    );
}
