import { getMeQueryKey } from "@propfirmcore/api-client";
import type { Me } from "@propfirmcore/contracts/auth";
import { useQuery } from "@tanstack/react-query";
import { getRouteApi } from "@tanstack/react-router";
import { loadMe } from "@/lib/api.ts";

const app = getRouteApi("/_app");

/** The signed-in User, live: the KYC return page refreshes it. */
export function useLiveMe(): Me {
    const { me } = app.useRouteContext();
    const live = useQuery({
        queryKey: getMeQueryKey(),
        queryFn: loadMe,
        initialData: me,
        staleTime: "static",
    });
    return (live.data ?? me) as Me;
}
