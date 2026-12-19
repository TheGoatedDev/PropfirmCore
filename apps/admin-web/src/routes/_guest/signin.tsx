import { DemoNotice } from "@propfirmcore/ui/components/demo-notice";
import { createFileRoute } from "@tanstack/react-router";
import { SignInForm } from "@/features/auth/sign-in-form.tsx";
import { isDemo } from "@/lib/demo.ts";

export const Route = createFileRoute("/_guest/signin")({
    loader: () => isDemo(),
    component: SignIn,
});

function SignIn() {
    const demo = Route.useLoaderData();
    return (
        <div className="space-y-6">
            {demo ? <DemoNotice /> : null}
            <SignInForm />
        </div>
    );
}
