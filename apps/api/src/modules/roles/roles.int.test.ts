import { createDb, firmRoles, user } from "@propfirmcore/db";
import { eq } from "drizzle-orm";
import { afterAll, expect, inject, it as test } from "vitest";

const cuid2Pattern = /^[a-z0-9]{24,}$/u;

const base = `http://localhost:${process.env.TEST_API_PORT ?? 3000}/v1`;
const { db, pool } = createDb(inject("databaseUrl"));

afterAll(() => pool.end());

function cookie(res: Response): string {
    return res.headers
        .getSetCookie()
        .map((c) => c.split(";")[0])
        .join("; ");
}

function post(
    path: string,
    body: unknown,
    headers: Record<string, string> = {}
): Promise<Response> {
    return fetch(`${base}${path}`, {
        method: "POST",
        headers: {
            origin: new URL(base).origin,
            "idempotency-key": crypto.randomUUID(),
            "content-type": "application/json",
            ...headers,
        },
        body: JSON.stringify(body),
    });
}

async function signUp(prefix: string) {
    const email = `${prefix}${Date.now()}@example.com`;
    const res = await post("/auth/sign-up/email", {
        name: prefix,
        email,
        password: "password12",
    });
    // biome-ignore lint/suspicious/noMisplacedAssertion: test helper, only called inside test bodies
    expect(res.ok).toBe(true);
    const { user: u } = (await res.json()) as { user: { id: string } };
    return { id: u.id, email, session: cookie(res) };
}

async function until(check: () => Promise<boolean>) {
    for (let i = 0; i < 40; i += 1) {
        // biome-ignore lint/performance/noAwaitInLoops: polling; each check waits for the previous one
        if (await check()) {
            return;
        }
        await new Promise((r) => setTimeout(r, 50));
    }
    throw new Error("condition never held");
}

test("a custom Role grants its Permissions after NOTIFY", async () => {
    const lister = await signUp("lister");
    const listUsers = () =>
        fetch(`${base}/users`, {
            headers: {
                origin: new URL(base).origin,
                "idempotency-key": crypto.randomUUID(),
                cookie: lister.session,
            },
        });
    expect((await listUsers()).status).toBe(403);

    await db
        .insert(firmRoles)
        .values({ name: "user-lister", permissions: { user: ["list"] } });
    await db
        .update(user)
        .set({ role: "user-lister" })
        .where(eq(user.id, lister.id));
    await pool.query("select pg_notify($1, $2)", ["firm_roles", ""]);

    await until(async () => (await listUsers()).status === 200);

    await db.delete(firmRoles).where(eq(firmRoles.name, "user-lister"));
    await pool.query("select pg_notify($1, $2)", ["firm_roles", ""]);
    await until(async () => (await listUsers()).status === 403);
});

function call(
    method: string,
    path: string,
    session: string,
    body?: unknown
): Promise<Response> {
    return fetch(`${base}${path}`, {
        method,
        headers: {
            origin: new URL(base).origin,
            "idempotency-key": crypto.randomUUID(),
            cookie: session,
            ...(body === undefined
                ? {}
                : { "content-type": "application/json" }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
    });
}

async function signIn(email: string, password: string) {
    const res = await post("/auth/sign-in/email", { email, password });
    // biome-ignore lint/suspicious/noMisplacedAssertion: test helper, only called inside test bodies
    expect(res.ok).toBe(true);
    return cookie(res);
}

async function setRole(id: string, role: string) {
    await db.update(user).set({ role }).where(eq(user.id, id));
}

interface RoleOut {
    builtin: boolean;
    name: string;
    permissions: Record<string, string[]>;
    userCount: number;
}

test("Role CRUD keeps Staff within their own Role", async () => {
    const admin = await signIn("admin@example.com", "changeme");
    const lead = await signUp("lead");
    const junior = await signUp("junior");

    expect((await call("GET", "/roles", lead.session)).status).toBe(403);

    const leadPerms = {
        role: ["write"],
        user: ["list"],
        payout: ["read", "list", "approve"],
    };
    const created = await call("POST", "/roles", admin, {
        name: "support-lead",
        permissions: leadPerms,
    });
    expect(created.status).toBe(201);
    const lead1 = (await created.json()) as RoleOut & { id: string };
    // New Roles get a CUID2 id; the URL uses it, not the name.
    expect(lead1.id).toMatch(cuid2Pattern);
    expect(created.headers.get("location")).toBe(`/v1/roles/${lead1.id}`);
    expect(lead1.permissions).toEqual({
        user: ["list"],
        role: ["write"],
        payout: ["read", "list", "approve"],
    });

    const refused = await Promise.all(
        ["admin", "support-lead", "Bad Name"].map(
            async (name) =>
                (await call("POST", "/roles", admin, { name, permissions: {} }))
                    .status
        )
    );
    expect(refused).toEqual([409, 409, 422]);
    expect(
        (
            await call("POST", "/roles", admin, {
                name: "odd",
                permissions: { session: ["list"] },
            })
        ).status
    ).toBe(422);
    expect(
        (
            await call("POST", "/roles", admin, {
                name: "finance",
                permissions: { payout: ["read", "pay"] },
            })
        ).status
    ).toBe(201);

    await setRole(lead.id, "support-lead");
    const idOf = async (name: string): Promise<string> => {
        const { data } = (await (
            await call("GET", "/roles?limit=200", admin)
        ).json()) as { data: (RoleOut & { id: string })[] };
        return data.find((r) => r.name === name)?.id ?? name;
    };

    const { data: listed } = (await (
        await call("GET", "/roles", lead.session)
    ).json()) as { data: RoleOut[] };
    expect(listed.map((r) => r.name)).toEqual(
        expect.arrayContaining(["trader", "admin", "support-lead", "finance"])
    );
    expect(listed.find((r) => r.name === "admin")?.builtin).toBe(true);
    expect(listed.find((r) => r.name === "support-lead")?.userCount).toBe(1);

    expect(
        (
            await call("POST", "/roles", lead.session, {
                name: "support-junior",
                permissions: { payout: ["read"] },
            })
        ).status
    ).toBe(201);
    expect(
        (
            await call("POST", "/roles", lead.session, {
                name: "sneaky",
                permissions: { firm: ["write"] },
            })
        ).status
    ).toBe(403);

    expect(
        (
            await call("PUT", `/roles/${await idOf("finance")}`, lead.session, {
                permissions: { payout: ["read"] },
            })
        ).status
    ).toBe(403);
    expect(
        (await call("DELETE", `/roles/${await idOf("finance")}`, lead.session))
            .status
    ).toBe(403);
    expect(
        (
            await call(
                "PUT",
                `/roles/${await idOf("support-lead")}`,
                lead.session,
                {
                    permissions: leadPerms,
                }
            )
        ).status
    ).toBe(403);
    expect(
        (
            await call(
                "DELETE",
                `/roles/${await idOf("support-lead")}`,
                lead.session
            )
        ).status
    ).toBe(403);
    expect(
        (
            await call("PUT", `/roles/${await idOf("admin")}`, admin, {
                permissions: {},
            })
        ).status
    ).toBe(403);
    expect((await call("DELETE", "/roles/ghost", admin)).status).toBe(404);

    const edited = await call(
        "PUT",
        `/roles/${await idOf("support-junior")}`,
        lead.session,
        {
            permissions: { payout: ["read", "list"] },
        }
    );
    expect(edited.status).toBe(200);
    expect(
        (
            await call(
                "PUT",
                `/roles/${await idOf("support-junior")}`,
                lead.session,
                {
                    permissions: { payout: ["pay"] },
                }
            )
        ).status
    ).toBe(403);

    await setRole(junior.id, "support-junior");
    expect(
        (
            await call(
                "DELETE",
                `/roles/${await idOf("support-junior")}`,
                lead.session
            )
        ).status
    ).toBe(409);
    await setRole(junior.id, "trader");
    expect(
        (
            await call(
                "DELETE",
                `/roles/${await idOf("support-junior")}`,
                lead.session
            )
        ).status
    ).toBe(204);

    await setRole(lead.id, "trader");
    const deleted = await Promise.all(
        ["support-lead", "finance"].map(
            async (name) =>
                (await call("DELETE", `/roles/${await idOf(name)}`, admin))
                    .status
        )
    );
    expect(deleted).toEqual([204, 204]);
});
