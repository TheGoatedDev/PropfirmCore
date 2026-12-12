import { zodResolver } from "@hookform/resolvers/zod";
import {
    errorMessage,
    getMeQueryKey,
    signInEmail,
} from "@propfirmcore/api-client";
import { signInBodySchema } from "@propfirmcore/contracts/auth";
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

export function SignInForm() {
    const setError = useUi((s) => s.setError);
    const qc = useQueryClient();
    const navigate = useNavigate();
    // The same schema the API's signInEmail body uses.
    const form = useForm<z.infer<typeof signInBodySchema>>({
        resolver: zodResolver(signInBodySchema),
        defaultValues: { email: "", password: "" },
    });

    async function submit(body: z.infer<typeof signInBodySchema>) {
        setError(null);
        const { error } = await signInEmail({
            body,
            throwOnError: false,
        });
        if (error) {
            setError(errorMessage(error, "Sign in failed"));
            return;
        }
        await qc.query({ queryKey: getMeQueryKey(), queryFn: fetchMe });
        await navigate({ to: "/" });
    }

    return (
        <Card>
            <CardHeader>
                <CardTitle>Sign in</CardTitle>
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
                            name="email"
                            render={({ field, fieldState }) => (
                                <FormItem>
                                    <FormLabel htmlFor="email">Email</FormLabel>
                                    <Input
                                        id="email"
                                        type="email"
                                        data-testid="sign-in-email"
                                        aria-invalid={
                                            fieldState.invalid || undefined
                                        }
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
                                        id="password"
                                        type="password"
                                        data-testid="sign-in-password"
                                        aria-invalid={
                                            fieldState.invalid || undefined
                                        }
                                        {...field}
                                    />
                                    <FormMessage>
                                        {fieldState.error?.message}
                                    </FormMessage>
                                </FormItem>
                            )}
                        />
                        <Button type="submit" data-testid="sign-in-submit">
                            Sign in
                        </Button>
                    </form>
                </Form>
                <p className="mt-3 text-sm">
                    <Link to="/signup" className="underline">
                        Sign up
                    </Link>
                </p>
            </CardContent>
        </Card>
    );
}
