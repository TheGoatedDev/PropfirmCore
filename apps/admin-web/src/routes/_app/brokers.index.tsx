import { Button } from "@propfirmcore/ui/components/button";
import {
    createFileRoute,
    stripSearchParams,
    useNavigate,
} from "@tanstack/react-router";
import { Plus } from "lucide-react";
import { useCallback } from "react";
import {
    BrokersTable,
    brokerSearchDefaults,
    brokerSearchSchema,
} from "@/features/brokers/brokers-table.tsx";
import { useCan } from "@/hooks/use-access.ts";

export const Route = createFileRoute("/_app/brokers/")({
    validateSearch: brokerSearchSchema,
    search: { middlewares: [stripSearchParams(brokerSearchDefaults)] },
    component: Brokers,
});

function Brokers() {
    const navigate = useNavigate();
    const can = useCan();
    const add = useCallback(
        () => void navigate({ to: "/brokers/new" }),
        [navigate]
    );
    return (
        <BrokersTable
            actions={
                can("firm", "write") && (
                    <Button data-testid="add-broker" onClick={add}>
                        <Plus />
                        Add broker
                    </Button>
                )
            }
        />
    );
}
