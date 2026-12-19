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
import { useForm } from "react-hook-form";
import type { z } from "zod";
import { useUi } from "@/hooks/use-ui.ts";
import { fetchMe } from "@/lib/api.ts";

export function SignUpForm() {
    const setError = useUi((s) => s.setError);
    const qc = useQueryClient();
    const navigate = useNavigate();
    // The same schema the API's signUpWithEmailAndPassword body uses.
    const form = useForm<z.infer<typeof signUpBodySchema>>({
        resolver: zodResolver(signUpBodySchema),
        defaultValues: { name: "", email: "", password: "" },
    });

    async function submit(body: z.infer<typeof signUpBodySchema>) {
        setError(null);
        const { error } = await signUpWithEmailAndPassword({
            body,
            throwOnError: false,
        });
        if (error) {
            setError(errorMessage(error, "Sign up failed"));
            return;
        }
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
                            render={({ field, fieldState }) => (
                                <FormItem>
                                    <FormLabel htmlFor="name">Name</FormLabel>
                                    <Input
                                        aria-invalid={
                                            fieldState.invalid || undefined
                                        }
                                        data-testid="sign-up-name"
                                        id="name"
                                        type="text"
                                        {...field}
                                    />
                                    <FormMessage>
                                        {fieldState.error?.message}
                                    </FormMessage>
                                </FormItem>
                            )}
                        />
                        <FormField
                            control={form.control}
                            name="email"
                            render={({ field, fieldState }) => (
                                <FormItem>
                                    <FormLabel htmlFor="email">Email</FormLabel>
                                    <Input
                                        aria-invalid={
                                            fieldState.invalid || undefined
                                        }
                                        data-testid="sign-up-email"
                                        id="email"
                                        type="email"
                                        {...field}
                                    />
                                    <FormMessage>
                                        {fieldState.error?.message}
                                    </FormMessage>
                                </FormItem>
                            )}
                        />
                        <FormField
                            control={form.control}
                            name="password"
                            render={({ field, fieldState }) => (
                                <FormItem>
                                    <FormLabel htmlFor="password">
                                        Password
                                    </FormLabel>
                                    <Input
                                        aria-invalid={
                                            fieldState.invalid || undefined
                                        }
                                        data-testid="sign-up-password"
                                        id="password"
                                        type="password"
                                        {...field}
                                    />
                                    <FormMessage>
                                        {fieldState.error?.message}
                                    </FormMessage>
                                </FormItem>
                            )}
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
