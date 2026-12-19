import type { RenderedEmail } from "@propfirmcore/emails";
import { event } from "@propfirmcore/telemetry";
import { createTransport } from "nodemailer";

export interface Mailer {
    /** False when SMTP_URL is not set: callers answer 503 before doing work. */
    enabled: boolean;
    send: (to: string, mail: RenderedEmail) => Promise<void>;
}

export const disabledMailer: Mailer = {
    enabled: false,
    send: () => Promise.reject(new Error("SMTP_URL is not set")),
};

export function createMailer(smtpUrl: string, from: string): Mailer {
    const transport = createTransport(smtpUrl);
    return {
        enabled: true,
        async send(to, mail) {
            event.set({ "app.mail.template": mail.template });
            try {
                await transport.sendMail({
                    from,
                    to,
                    subject: mail.subject,
                    html: mail.html,
                    text: mail.text,
                });
                event.set({ "app.mail.outcome": "sent" });
            } catch (error) {
                event.set({ "app.mail.outcome": "failed" });
                throw error;
            }
        },
    };
}
