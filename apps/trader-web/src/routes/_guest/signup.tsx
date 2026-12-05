import { createFileRoute } from "@tanstack/react-router";
import { SignUpForm } from "@/features/auth/sign-up-form.tsx";

export const Route = createFileRoute("/_guest/signup")({
    component: SignUpForm,
});
