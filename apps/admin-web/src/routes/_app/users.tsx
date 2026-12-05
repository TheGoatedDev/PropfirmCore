import { createFileRoute, stripSearchParams } from "@tanstack/react-router";
import { UsersPage } from "@/features/users/users-page.tsx";
import {
    userSearchDefaults,
    userSearchSchema,
} from "@/features/users/users-table.tsx";
import { requires } from "@/hooks/use-access.ts";

export const Route = createFileRoute("/_app/users")({
    validateSearch: userSearchSchema,
    search: { middlewares: [stripSearchParams(userSearchDefaults)] },
    beforeLoad: requires("user", "list"),
    component: UsersPage,
    staticData: { crumb: "Users" },
});
