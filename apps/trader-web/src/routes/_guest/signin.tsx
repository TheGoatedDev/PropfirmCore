import { createFileRoute } from "@tanstack/react-router";
import { SignInForm } from "@/features/auth/sign-in-form.tsx";

export const Route = createFileRoute("/_guest/signin")({
    component: SignInForm,
});
