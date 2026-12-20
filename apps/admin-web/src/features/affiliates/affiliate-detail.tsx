import { zodResolver } from "@hookform/resolvers/zod";
import {
    byUrl,
    createAffiliateAdjustment,
    errorMessage,
    fetchAll,
    getAffiliateQueryOptions,
    listAffiliateEntries,
    listAffiliateEntriesQueryKey,
} from "@propfirmcore/api-client";
import { entryState } from "@propfirmcore/contracts/affiliates";
import { fromMinor, toMinor } from "@propfirmcore/contracts/shared";
import { Button } from "@propfirmcore/ui/components/button";
import { DescriptionList } from "@propfirmcore/ui/components/description-list";
import {
    Form,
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
import { useShowMore } from "@propfirmcore/ui/components/show-more";
import { toast } from "@propfirmcore/ui/components/sonner";
import { StatusBadge } from "@propfirmcore/ui/components/status-badge";
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from "@propfirmcore/ui/components/table";
import {
    formatAmount,
    formatDateTime,
    formatEnum,
    formatPercent,
} from "@propfirmcore/ui/lib/format";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Ban, Banknote, CircleCheck } from "lucide-react";
import type { ChangeEvent } from "react";
import { useCallback } from "react";
import type { ControllerProps, ControllerRenderProps } from "react-hook-form";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { money } from "@/features/affiliates/affiliate-money.ts";
import { useAffiliateActions } from "@/features/affiliates/affiliates-table.tsx";
import { useCan } from "@/hooks/use-access.ts";
import { useUi } from "@/hooks/use-ui.ts";
import { idempotent } from "@/lib/api.ts";

// The form takes major units; the API takes minor.
const adjustmentForm = z.object({
    amount: z
        .number({ error: "Enter an amount" })
        .refine((n) => n !== 0, "Not zero"),
    note: z.string().trim().min(1, "Say why").max(500),
});
type AdjustmentForm = z.infer<typeof adjustmentForm>;

function AmountInput({
    field,
    invalid,
}: {
    field: ControllerRenderProps<AdjustmentForm, "amount">;
    invalid: boolean;
}) {
    const { onChange } = field;
    const change = useCallback(
        (e: ChangeEvent<HTMLInputElement>) => onChange(e.target.valueAsNumber),
        [onChange]
    );
    return (
        <Input
            aria-describedby={invalid ? "adjust-amount-error" : undefined}
            aria-invalid={invalid || undefined}
            data-testid="adjust-amount"
            id="adjust-amount"
            inputMode="decimal"
            onBlur={field.onBlur}
            onChange={change}
            placeholder="-25.00"
            step="0.01"
            type="number"
            value={Number.isNaN(field.value) ? "" : field.value}
        />
    );
}

const renderAmount: ControllerProps<AdjustmentForm, "amount">["render"] = ({
    field,
    fieldState,
}) => (
    <FormItem>
        <FormLabel htmlFor="adjust-amount">Amount</FormLabel>
        <AmountInput field={field} invalid={fieldState.invalid} />
        <FormMessage id="adjust-amount-error">
            {fieldState.error?.message}
        </FormMessage>
    </FormItem>
);

const renderNote: ControllerProps<AdjustmentForm, "note">["render"] = ({
    field,
    fieldState,
}) => (
    <FormItem>
        <FormLabel htmlFor="adjust-note">Note</FormLabel>
        <Input
            aria-describedby={
                fieldState.invalid ? "adjust-note-error" : undefined
            }
            aria-invalid={fieldState.invalid || undefined}
            data-testid="adjust-note"
            id="adjust-note"
            placeholder="Why, for the ledger"
            {...field}
        />
        <FormMessage id="adjust-note-error">
            {fieldState.error?.message}
        </FormMessage>
    </FormItem>
);

function AdjustmentSection({ id, currency }: { id: string; currency: string }) {
    const setError = useUi((s) => s.setError);
    const qc = useQueryClient();
    const form = useForm<AdjustmentForm>({
        resolver: zodResolver(adjustmentForm),
        defaultValues: { amount: Number.NaN, note: "" },
    });
    const add = useMutation({
        mutationFn: (v: AdjustmentForm) =>
            createAffiliateAdjustment({
                path: { id },
                headers: idempotent(),
                body: { amount: toMinor(v.amount, currency), note: v.note },
            }),
        onSuccess: async () => {
            toast.success("Adjustment added");
            form.reset();
            await qc.invalidateQueries({ predicate: byUrl("/affiliates") });
        },
        onError: (error) => setError(errorMessage(error, "Adjustment failed")),
    });
    const submit = useCallback(
        (v: AdjustmentForm) => {
            setError(null);
            add.mutate(v);
        },
        [add, setError]
    );
    return (
        <PageSection title={`Add an adjustment (${currency})`}>
            <Form {...form}>
                <form
                    className="grid max-w-xl gap-3 sm:grid-cols-[10rem_1fr_auto] sm:items-start"
                    noValidate
                    onSubmit={form.handleSubmit(submit)}
                >
                    <FormField
                        control={form.control}
                        name="amount"
                        render={renderAmount}
                    />
                    <FormField
                        control={form.control}
                        name="note"
                        render={renderNote}
                    />
                    <Button
                        className="sm:mt-6"
                        data-testid="adjust-save"
                        disabled={add.isPending}
                        type="submit"
                    >
                        Add
                    </Button>
                </form>
            </Form>
        </PageSection>
    );
}

function LedgerSection({ id }: { id: string }) {
    const list = useQuery({
        queryKey: listAffiliateEntriesQueryKey({ path: { id } }),
        queryFn: () =>
            fetchAll((cursor) =>
                listAffiliateEntries({
                    path: { id },
                    query: { limit: 200, cursor, sort: "-createdAt" },
                })
            ),
    });
    const rows = list.data ?? [];
    const { visible, footer } = useShowMore(rows);
    return (
        <PageSection title="Ledger">
            {rows.length === 0 ? (
                <EmptyNote>
                    {list.isLoading ? "Loading…" : "No entries."}
                </EmptyNote>
            ) : (
                <>
                    <Table data-testid="affiliate-ledger">
                        <TableHeader>
                            <TableRow>
                                <TableHead>Date</TableHead>
                                <TableHead>Entry</TableHead>
                                <TableHead className="hidden md:table-cell">
                                    Payment
                                </TableHead>
                                <TableHead className="hidden sm:table-cell">
                                    Status
                                </TableHead>
                                <TableHead className="text-right">
                                    Amount
                                </TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {visible.map((e) => (
                                <TableRow key={e.id}>
                                    <TableCell className="whitespace-normal tabular-nums">
                                        {formatDateTime(e.createdAt)}
                                    </TableCell>
                                    <TableCell className="whitespace-normal">
                                        {formatEnum(e.kind)}
                                        {e.rate === null
                                            ? null
                                            : ` at ${formatPercent(e.rate)}`}
                                        {e.note ? (
                                            <span className="text-muted-foreground block text-xs">
                                                {e.note}
                                            </span>
                                        ) : null}
                                        {/* Narrow screens have no Status column. */}
                                        <span className="mt-1 block sm:hidden">
                                            <StatusBadge
                                                status={entryState(e)}
                                            />
                                        </span>
                                    </TableCell>
                                    <TableCell className="hidden font-mono text-xs md:table-cell">
                                        {e.paymentId ?? "—"}
                                    </TableCell>
                                    <TableCell className="hidden sm:table-cell">
                                        <StatusBadge status={entryState(e)} />
                                    </TableCell>
                                    <TableCell className="text-right tabular-nums">
                                        {formatAmount(
                                            fromMinor(e.amount, e.currency)
                                        )}
                                    </TableCell>
                                </TableRow>
                            ))}
                        </TableBody>
                    </Table>
                    {footer}
                </>
            )}
        </PageSection>
    );
}

export function AffiliateDetail({ id }: { id: string }) {
    const can = useCan();
    const one = useQuery(getAffiliateQueryOptions({ path: { id } }));
    const { pay, toggle, pending } = useAffiliateActions();
    const a = one.data;
    const onPay = useCallback(() => a && void pay(a), [a, pay]);
    const onToggle = useCallback(() => a && void toggle(a), [a, toggle]);
    if (!a) {
        return (
            <EmptyNote>
                {one.status === "pending" ? "Loading…" : "Affiliate not found."}
            </EmptyNote>
        );
    }
    const { earnings: e } = a;
    return (
        <div className="space-y-8">
            <PageSection
                action={
                    <div className="flex flex-wrap gap-2">
                        {can("affiliate", "pay") ? (
                            <Button
                                data-testid="affiliate-pay"
                                disabled={pending || e.payable <= 0}
                                onClick={onPay}
                            >
                                <Banknote />
                                Mark paid
                            </Button>
                        ) : null}
                        {can("affiliate", "disable") ? (
                            <Button
                                data-testid="affiliate-toggle"
                                disabled={pending}
                                onClick={onToggle}
                                variant="outline"
                            >
                                {a.disabled ? <CircleCheck /> : <Ban />}
                                {a.disabled ? "Enable" : "Disable"}
                            </Button>
                        ) : null}
                    </div>
                }
                title={a.email}
            >
                <DescriptionList
                    data-testid="affiliate-summary"
                    items={[
                        ["Name", a.name],
                        ["Code", <code key="c">{a.code}</code>],
                        [
                            "Status",
                            <StatusBadge
                                key="s"
                                status={a.disabled ? "disabled" : "active"}
                            />,
                        ],
                        ["Referrals", String(a.referrals)],
                        ["Payable", money(e.payable, e.currency)],
                        ["Accrued, unpaid", money(e.accrued, e.currency)],
                        ["Held by disputes", money(e.held, e.currency)],
                        ["Paid so far", money(e.paid, e.currency)],
                    ]}
                />
            </PageSection>
            {can("affiliate", "adjust") ? (
                <AdjustmentSection currency={e.currency} id={a.userId} />
            ) : null}
            <LedgerSection id={a.userId} />
        </div>
    );
}
