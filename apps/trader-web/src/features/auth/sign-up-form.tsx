import { zodResolver } from "@hookform/resolvers/zod";
import {
    errorMessage,
    getMeQueryKey,
    signUpWithEmailAndPassword,
} from "@propfirmcore/api-client";
import { signUpBodySchema } from "@propfirmcore/contracts/auth";
import { Button } from "@propfirmcore/ui/components/button";
import {
    Card,
    CardContent,
    CardHeader,
    CardTitle,
} from "@propfirmcore/ui/components/card";
import {
    Form,
    FormField,
    FormItem,
    FormLabel,
    FormMessage,
} from "@propfirmcore/ui/components/form";
import { Input } from "@propfirmcore/ui/components/input";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import type {
    ControllerFieldState,
    ControllerRenderProps,
} from "react-hook-form";
import { useForm } from "react-hook-form";
import type { z } from "zod";
import {
    clearReferral,
    readReferral,
} from "@/features/affiliates/referral-cookie.ts";
import { useUi } from "@/hooks/use-ui.ts";
import { fetchMe } from "@/lib/api.ts";

type FormValues = z.infer<typeof signUpBodySchema>;

function renderName({
    field,
    fieldState,
}: {
    field: ControllerRenderProps<FormValues, "name">;
    fieldState: ControllerFieldState;
}) {
    return (
        <FormItem>
            <FormLabel htmlFor="name">Name</FormLabel>
            <Input
                aria-invalid={fieldState.invalid || undefined}
                data-testid="sign-up-name"
                id="name"
                type="text"
                {...field}
            />
            <FormMessage>{fieldState.error?.message}</FormMessage>
        </FormItem>
    );
}

function renderEmail({
    field,
    fieldState,
}: {
    field: ControllerRenderProps<FormValues, "email">;
    fieldState: ControllerFieldState;
}) {
    return (
        <FormItem>
            <FormLabel htmlFor="email">Email</FormLabel>
            <Input
                aria-invalid={fieldState.invalid || undefined}
                data-testid="sign-up-email"
                id="email"
                type="email"
                {...field}
            />
            <FormMessage>{fieldState.error?.message}</FormMessage>
        </FormItem>
    );
}

function renderPassword({
    field,
    fieldState,
}: {
    field: ControllerRenderProps<FormValues, "password">;
    fieldState: ControllerFieldState;
}) {
    return (
        <FormItem>
            <FormLabel htmlFor="password">Password</FormLabel>
            <Input
                aria-invalid={fieldState.invalid || undefined}
                data-testid="sign-up-password"
                id="password"
                type="password"
                {...field}
            />
            <FormMessage>{fieldState.error?.message}</FormMessage>
        </FormItem>
    );
}

export function SignUpForm() {
    const setError = useUi((s) => s.setError);
    const qc = useQueryClient();
    const navigate = useNavigate();
    // The same schema the API's signUpWithEmailAndPassword body uses.
    const form = useForm<FormValues>({
        resolver: zodResolver(signUpBodySchema),
        defaultValues: { name: "", email: "", password: "" },
    });

    async function submit(body: FormValues) {
        setError(null);
        const referralCode = readReferral(document.cookie);
        const { error } = await signUpWithEmailAndPassword({
            body: referralCode ? { ...body, referralCode } : body,
            throwOnError: false,
        });
        if (error) {
            setError(errorMessage(error, "Sign up failed"));
            return;
        }
        clearReferral();
        await qc.query({ queryKey: getMeQueryKey(), queryFn: fetchMe });
        await navigate({ to: "/" });
    }

    return (
        <Card>
            <CardHeader>
                <CardTitle>Sign up</CardTitle>
            </CardHeader>
            <CardContent>
                <Form {...form}>
                    <form
                        className="space-y-3"
                        noValidate
                        onSubmit={form.handleSubmit(submit)}
                    >
                        <FormField
                            control={form.control}
                            name="name"
                            render={renderName}
                        />
                        <FormField
                            control={form.control}
                            name="email"
                            render={renderEmail}
                        />
                        <FormField
                            control={form.control}
                            name="password"
                            render={renderPassword}
                        />
                        <Button data-testid="sign-up-submit" type="submit">
                            Sign up
                        </Button>
                    </form>
                </Form>
                <p className="mt-3 text-sm">
                    <Link className="underline" to="/signin">
                        Sign in
                    </Link>
                </p>
            </CardContent>
        </Card>
    );
}
