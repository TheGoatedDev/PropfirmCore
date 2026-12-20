import { zodResolver } from "@hookform/resolvers/zod";
import {
    createPayoutDestination,
    deletePayoutDestination,
    errorMessage,
    listPayoutDestinations,
    listPayoutDestinationsQueryKey,
} from "@propfirmcore/api-client";
import type { DestinationOut } from "@propfirmcore/contracts/payouts";
import { Button } from "@propfirmcore/ui/components/button";
import { Card, CardContent } from "@propfirmcore/ui/components/card";
import { ChoiceGroup } from "@propfirmcore/ui/components/choice-group";
import { useConfirm } from "@propfirmcore/ui/components/confirm-dialog";
import {
    Form,
    FormDescription,
    FormField,
    FormItem,
    FormLabel,
    FormMessage,
} from "@propfirmcore/ui/components/form";
import { Input } from "@propfirmcore/ui/components/input";
import {
    EmptyNote,
    PageSection,
} from "@propfirmcore/ui/components/page-section";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@propfirmcore/ui/components/select";
import { toast } from "@propfirmcore/ui/components/sonner";
import { StatusBadge } from "@propfirmcore/ui/components/status-badge";
import { formatDateTime, formatEnum } from "@propfirmcore/ui/lib/format";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import type { ReactNode } from "react";
import { useCallback } from "react";
import type { ControllerProps } from "react-hook-form";
import { useForm, useFormContext, useWatch } from "react-hook-form";
import { useUi } from "@/hooks/use-ui.ts";
import type {
    DestinationFormat,
    DestinationFormValues,
} from "./destination-form.ts";
import {
    bodyOf,
    destinationFormats,
    destinationFormSchema,
    emptyDestination,
    formatLabels,
} from "./destination-form.ts";

type Body = ReturnType<typeof bodyOf>;
type TextField = Exclude<keyof DestinationFormValues, "format" | "accountType">;

const choices = destinationFormats.map((f) => ({
    value: f,
    ...formatLabels[f],
}));

interface FieldSpec {
    hint?: string;
    label: string;
    mono?: boolean;
}

const specs: Record<Exclude<TextField, "holderName">, FieldSpec> = {
    iban: { label: "IBAN", mono: true },
    currency: {
        label: "Account currency",
        hint: "Three letters, such as EUR.",
    },
    routingNumber: { label: "Routing number", mono: true },
    accountNumber: { label: "Account number", mono: true },
    sortCode: { label: "Sort code", mono: true },
    address: {
        label: "Wallet address",
        hint: "Paste it from your wallet. Funds sent to a wrong address cannot be recovered.",
        mono: true,
    },
};

const fieldsOf: Record<DestinationFormat, (keyof typeof specs)[]> = {
    iban: ["iban", "currency"],
    ach: ["routingNumber", "accountNumber"],
    sortCode: ["sortCode", "accountNumber"],
    evm: ["address"],
};

type Render<N extends keyof DestinationFormValues> = ControllerProps<
    DestinationFormValues,
    N
>["render"];

function textRenderer(name: keyof typeof specs): Render<typeof name> {
    const spec = specs[name];
    return function renderText({ field, fieldState }) {
        return (
            <FormItem>
                <FormLabel htmlFor={name}>{spec.label}</FormLabel>
                <Input
                    aria-invalid={fieldState.invalid || undefined}
                    autoComplete="off"
                    className={spec.mono ? "font-mono" : undefined}
                    id={name}
                    spellCheck={false}
                    {...field}
                />
                {spec.hint ? (
                    <FormDescription>{spec.hint}</FormDescription>
                ) : null}
                <FormMessage>{fieldState.error?.message}</FormMessage>
            </FormItem>
        );
    };
}

const textRenderers = Object.fromEntries(
    Object.keys(specs).map((k) => [k, textRenderer(k as keyof typeof specs)])
) as Record<keyof typeof specs, Render<keyof typeof specs>>;

const renderFormat: Render<"format"> = ({ field }) => (
    <FormItem>
        <FormLabel id="format-label">Type</FormLabel>
        <ChoiceGroup
            aria-labelledby="format-label"
            choices={choices}
            data-testid="destination-format"
            onValueChange={field.onChange}
            value={field.value}
        />
    </FormItem>
);

function HolderLabel() {
    const format = useWatch<DestinationFormValues, "format">({
        name: "format",
    });
    return (
        <FormLabel htmlFor="holderName">
            {format === "evm" ? "Your full name" : "Name on the account"}
        </FormLabel>
    );
}

const renderHolder: Render<"holderName"> = ({ field, fieldState }) => (
    <FormItem>
        <HolderLabel />
        <Input
            aria-invalid={fieldState.invalid || undefined}
            autoComplete="name"
            id="holderName"
            {...field}
        />
        <FormMessage>{fieldState.error?.message}</FormMessage>
    </FormItem>
);

const renderAccountType: Render<"accountType"> = ({ field }) => (
    <FormItem>
        <FormLabel htmlFor="accountType">Account type</FormLabel>
        <Select onValueChange={field.onChange} value={field.value}>
            <SelectTrigger className="w-full" id="accountType">
                <SelectValue />
            </SelectTrigger>
            <SelectContent>
                <SelectItem value="checking">Checking</SelectItem>
                <SelectItem value="savings">Savings</SelectItem>
            </SelectContent>
        </Select>
    </FormItem>
);

function statusText(d: DestinationOut): ReactNode {
    if (d.status === "unconfirmed") {
        return "Check your email to confirm it.";
    }
    if (d.status === "held" && d.usableAt) {
        return `Can take payouts from ${formatDateTime(d.usableAt)}.`;
    }
    return "Can take payouts.";
}

function DestinationRow({
    d,
    onRemove,
}: {
    d: DestinationOut;
    onRemove: (d: DestinationOut) => void;
}) {
    const remove = useCallback(() => onRemove(d), [d, onRemove]);
    return (
        <div
            className="flex flex-wrap items-center gap-3 px-4 py-3"
            data-testid={`destination-${d.id}`}
        >
            <div className="min-w-0 flex-1 space-y-0.5">
                <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-sm">{d.label}</span>
                    <StatusBadge
                        data-testid={`destination-status-${d.id}`}
                        status={d.status === "held" ? "pending" : d.status}
                    >
                        {formatEnum(d.status)}
                    </StatusBadge>
                </div>
                <p className="text-muted-foreground text-sm">
                    {d.holderName}. {statusText(d)}
                </p>
            </div>
            <Button
                aria-label={`Remove ${d.label}`}
                onClick={remove}
                size="icon-sm"
                variant="ghost"
            >
                <Trash2 />
            </Button>
        </div>
    );
}

function DestinationFields() {
    const { control } = useFormContext<DestinationFormValues>();
    const format = useWatch({ control, name: "format" });
    return (
        <>
            <FormField control={control} name="format" render={renderFormat} />
            <FormField
                control={control}
                name="holderName"
                render={renderHolder}
            />
            {fieldsOf[format].map((name) => (
                <FormField
                    control={control}
                    key={`${format}-${name}`}
                    name={name}
                    render={textRenderers[name]}
                />
            ))}
            {format === "ach" ? (
                <FormField
                    control={control}
                    name="accountType"
                    render={renderAccountType}
                />
            ) : null}
        </>
    );
}

export function PayoutDestinations() {
    const setError = useUi((s) => s.setError);
    const qc = useQueryClient();
    const confirm = useConfirm();
    const list = useQuery({
        queryKey: listPayoutDestinationsQueryKey(),
        queryFn: () => listPayoutDestinations(),
    });
    const form = useForm<DestinationFormValues>({
        resolver: zodResolver(destinationFormSchema),
        defaultValues: emptyDestination,
    });
    const refresh = useCallback(
        () =>
            qc.invalidateQueries({
                queryKey: listPayoutDestinationsQueryKey(),
            }),
        [qc]
    );

    const add = useMutation({
        mutationFn: (body: Body) => createPayoutDestination({ body }),
        onSuccess: async (_, body) => {
            toast.success("Check your email to confirm the destination");
            form.reset({ ...emptyDestination, format: body.format });
            await refresh();
        },
        onError: (error) =>
            setError(errorMessage(error, "Could not add the destination")),
    });
    const remove = useMutation({
        mutationFn: (id: string) => deletePayoutDestination({ path: { id } }),
        onSuccess: async () => {
            toast.success("Destination removed");
            await refresh();
        },
        onError: (error) =>
            setError(errorMessage(error, "Could not remove the destination")),
    });
    const { mutate: addMutate } = add;
    const { mutate: removeMutate } = remove;

    const onRemove = useCallback(
        async (d: DestinationOut) => {
            const ok = await confirm({
                title: `Remove ${d.label}?`,
                description:
                    "Payouts already requested still go to it. New ones cannot.",
                confirmLabel: "Remove",
                variant: "destructive",
            });
            if (ok) {
                setError(null);
                removeMutate(d.id);
            }
        },
        [confirm, removeMutate, setError]
    );
    const onValid = useCallback(
        (values: DestinationFormValues) => {
            setError(null);
            addMutate(bodyOf(values));
        },
        [addMutate, setError]
    );

    const rows = list.data?.data;
    let listed: ReactNode = <EmptyNote>Loading…</EmptyNote>;
    if (rows?.length === 0) {
        listed = (
            <EmptyNote>
                No destinations yet. Add one to request payouts.
            </EmptyNote>
        );
    } else if (rows) {
        listed = (
            <Card>
                <CardContent className="divide-y p-0">
                    {rows.map((d) => (
                        <DestinationRow d={d} key={d.id} onRemove={onRemove} />
                    ))}
                </CardContent>
            </Card>
        );
    }

    return (
        <div className="space-y-8">
            <PageSection title="Your destinations">{listed}</PageSection>
            <PageSection title="Add a destination">
                <Card>
                    <CardContent>
                        <Form {...form}>
                            <form
                                className="space-y-4"
                                noValidate
                                onSubmit={form.handleSubmit(onValid)}
                            >
                                <DestinationFields />
                                <p className="text-muted-foreground text-sm">
                                    We email you a link to confirm it. Details
                                    are stored encrypted and shown only masked.
                                </p>
                                <Button
                                    data-testid="destination-submit"
                                    disabled={add.isPending}
                                    type="submit"
                                >
                                    Add destination
                                </Button>
                            </form>
                        </Form>
                    </CardContent>
                </Card>
            </PageSection>
        </div>
    );
}
