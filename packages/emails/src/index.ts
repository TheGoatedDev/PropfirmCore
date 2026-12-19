import { render } from "@react-email/render";
import { createElement } from "react";
import type { ConfirmDestinationProps } from "./templates/confirm-destination.tsx";
import ConfirmDestination from "./templates/confirm-destination.tsx";

export type { EmailBrand } from "./layout.tsx";
export type { ConfirmDestinationProps } from "./templates/confirm-destination.tsx";

export interface RenderedEmail {
    html: string;
    subject: string;
    /** Template name, for the wide event. */
    template: string;
    text: string;
}

const templates = {
    confirmDestination: {
        component: ConfirmDestination,
        subject: () => "Confirm your payout destination",
    },
} as const;

interface PropsOf {
    confirmDestination: ConfirmDestinationProps;
}

export type EmailTemplate = keyof PropsOf;

/** Renders a template to HTML and plain text. */
export async function renderEmail<T extends EmailTemplate>(
    template: T,
    props: PropsOf[T]
): Promise<RenderedEmail> {
    const { component, subject } = templates[template];
    const node = createElement(component, props);
    const [html, text] = await Promise.all([
        render(node),
        render(node, { plainText: true }),
    ]);
    return { html, text, subject: subject(), template };
}
