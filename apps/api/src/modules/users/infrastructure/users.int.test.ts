import { expect, it as test } from "vitest";

const base = `http://localhost:${process.env.TEST_API_PORT ?? 3000}/v1`;

function cookie(res: Response): string {
    return res.headers
        .getSetCookie()
        .map((c) => c.split(";")[0])
        .join("; ");
}

function post(
    path: string,
    body?: unknown,
    headers: Record<string, string> = {},
    method = "POST"
): Promise<Response> {
    return fetch(`${base}${path}`, {
        method,
        headers: {
            origin: new URL(base).origin,
            "idempotency-key": crypto.randomUUID(),
            ...(body === undefined
                ? {}
                : { "content-type": "application/json" }),
            ...headers,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
    });
}

async function signIn(email: string) {
    const res = await post("/auth/sign-in/email", {
        email,
        password: "changeme",
    });
    // biome-ignore lint/suspicious/noMisplacedAssertion: test helper, only called inside test bodies
    expect(res.ok).toBe(true);
    return cookie(res);
}

interface Listed {
    data: {
        id: string;
        email: string;
        role: string | null;
        banned: boolean;
    }[];
    total: number;
}

test("scopes list, create, ban, and role", async () => {
    const admin = await signIn("admin@example.com");
    const email = `u${Date.now()}@example.com`;
    const signup = await post("/auth/sign-up/email", {
        name: "Trader",
        email,
        password: "password12",
    });
    expect(signup.ok).toBe(true);
    const trader = cookie(signup);

    const denied = await fetch(`${base}/users`, {
        headers: {
            origin: new URL(base).origin,
            "idempotency-key": crypto.randomUUID(),
            cookie: trader,
        },
    });
    expect(denied.status).toBe(403);

    const asAdmin = await fetch(`${base}/users?pageSize=100`, {
        headers: {
            origin: new URL(base).origin,
            "idempotency-key": crypto.randomUUID(),
            cookie: admin,
        },
    });
    expect(asAdmin.ok).toBe(true);
    const adminList = (await asAdmin.json()) as Listed;
    expect(adminList.data.some((u) => u.email === "admin@example.com")).toBe(
        true
    );

    const createdEmail = `c${Date.now()}@example.com`;
    const created = await post(
        "/users",
        {
            role: "trader",
            email: createdEmail,
            name: "New",
            password: "password12",
        },
        { cookie: admin }
    );
    expect(created.status).toBe(201);
    const createdUser = (await created.json()) as Listed["data"][0];
    expect(created.headers.get("location")).toBe(`/v1/users/${createdUser.id}`);
    const fetched = await fetch(`${base}/users/${createdUser.id}`, {
        headers: {
            origin: new URL(base).origin,
            "idempotency-key": crypto.randomUUID(),
            cookie: admin,
        },
    });
    expect(((await fetched.json()) as { email: string }).email).toBe(
        createdEmail
    );
    expect(createdUser.email).toBe(createdEmail);
    expect(createdUser.role).toBe("trader");

    const found = await fetch(
        `${base}/users?q=${encodeURIComponent(createdEmail)}`,
        {
            headers: {
                origin: new URL(base).origin,
                "idempotency-key": crypto.randomUUID(),
                cookie: admin,
            },
        }
    );
    const foundList = (await found.json()) as Listed;
    expect(foundList.total).toBe(1);
    expect(foundList.data[0]?.id).toBe(createdUser.id);

    const me = await fetch(`${base}/auth/me`, {
        headers: {
            origin: new URL(base).origin,
            "idempotency-key": crypto.randomUUID(),
            cookie: admin,
        },
    });
    const adminMe = (await me.json()) as { id: string };
    const selfBan = await post(`/users/${adminMe.id}/ban`, undefined, {
        cookie: admin,
    });
    expect(selfBan.status).toBe(403);
    const selfRole = await post(
        `/users/${adminMe.id}/role`,
        { role: "trader" },
        { cookie: admin },
        "PUT"
    );
    expect(selfRole.status).toBe(403);

    const roleRes = await post(
        `/users/${createdUser.id}/role`,
        { role: "admin" },
        { cookie: admin },
        "PUT"
    );
    expect(roleRes.ok).toBe(true);
    expect(((await roleRes.json()) as Listed["data"][0]).role).toBe("admin");

    const banRes = await post(`/users/${createdUser.id}/ban`, undefined, {
        cookie: admin,
    });
    expect(banRes.ok).toBe(true);
    expect(((await banRes.json()) as Listed["data"][0]).banned).toBe(true);

    const dup = await post(
        "/users",
        {
            role: "trader",
            email: createdEmail,
            name: "Dup",
            password: "password12",
        },
        { cookie: admin }
    );
    expect(dup.status).toBe(409);
});

function put(path: string, body: unknown, session: string) {
    return post(path, body, { cookie: session });
}

function send(method: string, path: string, body: unknown, session: string) {
    return post(path, body, { cookie: session }, method);
}

async function signUpAs(prefix: string) {
    const email = `${prefix}${Date.now()}@example.com`;
    const res = await post("/auth/sign-up/email", {
        name: prefix,
        email,
        password: "password12",
    });
    // biome-ignore lint/suspicious/noMisplacedAssertion: test helper, only called inside test bodies
    expect(res.ok).toBe(true);
    const { user } = (await res.json()) as { user: { id: string } };
    return { id: user.id, email };
}

test("custom Roles: Staff act only within their own Role", async () => {
    const admin = await signIn("admin@example.com");
    const adminId = (
        (await (
            await fetch(`${base}/auth/me`, {
                headers: {
                    origin: new URL(base).origin,
                    "idempotency-key": crypto.randomUUID(),
                    cookie: admin,
                },
            })
        ).json()) as { id: string }
    ).id;
    const perms = { user: ["list", "create", "ban", "set-role"] };
    expect(
        (await put("/roles", { name: "user-ops", permissions: perms }, admin))
            .ok
    ).toBe(true);

    const ops = await signUpAs("ops");
    const assigned = await send(
        "PUT",
        `/users/${ops.id}/role`,
        { role: "user-ops" },
        admin
    );
    expect(assigned.status).toBe(200);
    expect(((await assigned.json()) as Listed["data"][0]).role).toBe(
        "user-ops"
    );
    expect(
        (await send("PUT", `/users/${ops.id}/role`, { role: "ghost" }, admin))
            .status
    ).toBe(422);

    const opsSession = cookie(
        await post("/auth/sign-in/email", {
            email: ops.email,
            password: "password12",
        })
    );
    expect(
        (await put(`/users/${adminId}/ban`, undefined, opsSession)).status
    ).toBe(403);
    expect(
        (
            await send(
                "PUT",
                `/users/${adminId}/role`,
                { role: "trader" },
                opsSession
            )
        ).status
    ).toBe(403);
    const stamp = Date.now();
    expect(
        (
            await put(
                "/users",
                {
                    role: "admin",
                    email: `esc${stamp}@example.com`,
                    name: "Esc",
                    password: "password12",
                },
                opsSession
            )
        ).status
    ).toBe(403);

    const peer = await signUpAs("peer");
    expect(
        (
            await send(
                "PUT",
                `/users/${peer.id}/role`,
                { role: "user-ops" },
                opsSession
            )
        ).status
    ).toBe(200);
    expect(
        (await put(`/users/${peer.id}/ban`, undefined, opsSession)).status
    ).toBe(200);

    const filtered = (await (
        await fetch(`${base}/users?role=user-ops&pageSize=100`, {
            headers: {
                origin: new URL(base).origin,
                "idempotency-key": crypto.randomUUID(),
                cookie: admin,
            },
        })
    ).json()) as Listed;
    expect(filtered.data.map((u) => u.id)).toEqual(
        expect.arrayContaining([ops.id, peer.id])
    );
});

test("refuses to leave no unbanned Admin", async () => {
    const admin = await signIn("admin@example.com");
    const adminId = (
        (await (
            await fetch(`${base}/auth/me`, {
                headers: {
                    origin: new URL(base).origin,
                    "idempotency-key": crypto.randomUUID(),
                    cookie: admin,
                },
            })
        ).json()) as { id: string }
    ).id;
    const all = {
        user: ["list", "create", "ban", "set-role"],
        role: ["write"],
        payment: ["complete", "read", "list"],
        tradingAccount: [
            "read",
            "list",
            "fail",
            "pass",
            "resync",
            "reactivate",
        ],
        payout: ["read", "list", "approve", "reject", "pay"],
        firm: ["read", "write"],
        broker: ["credentials"],
        kyc: ["write"],
    };
    expect(
        (await put("/roles", { name: "everything", permissions: all }, admin))
            .ok
    ).toBe(true);
    const root = await signUpAs("root");
    expect(
        (
            await send(
                "PUT",
                `/users/${root.id}/role`,
                { role: "everything" },
                admin
            )
        ).ok
    ).toBe(true);
    const rootSession = cookie(
        await post("/auth/sign-in/email", {
            email: root.email,
            password: "password12",
        })
    );

    const others = (await (
        await fetch(`${base}/users?role=admin&banned=false&pageSize=100`, {
            headers: {
                origin: new URL(base).origin,
                "idempotency-key": crypto.randomUUID(),
                cookie: admin,
            },
        })
    ).json()) as Listed;
    for (const u of others.data) {
        if (u.id === adminId) {
            continue;
        }
        expect(
            // biome-ignore lint/performance/noAwaitInLoops: one ban at a time; concurrent bans race the last-Admin guard under test
            (await put(`/users/${u.id}/ban`, undefined, rootSession)).ok
        ).toBe(true);
    }

    expect(
        (await put(`/users/${adminId}/ban`, undefined, rootSession)).status
    ).toBe(409);
    expect(
        (
            await send(
                "PUT",
                `/users/${adminId}/role`,
                { role: "trader" },
                rootSession
            )
        ).status
    ).toBe(409);

    await Promise.all(
        others.data
            .filter((u) => u.id !== adminId)
            .map((u) => put(`/users/${u.id}/unban`, undefined, admin))
    );
});

test("concurrent bans cannot remove the last two Admins", async () => {
    const admin = await signIn("admin@example.com");
    const adminId = (
        (await (
            await fetch(`${base}/auth/me`, {
                headers: {
                    origin: new URL(base).origin,
                    "idempotency-key": crypto.randomUUID(),
                    cookie: admin,
                },
            })
        ).json()) as { id: string }
    ).id;
    const stamp = Date.now();
    const all = {
        user: ["list", "create", "ban", "set-role"],
        role: ["write"],
        payment: ["complete", "read", "list"],
        tradingAccount: [
            "read",
            "list",
            "fail",
            "pass",
            "resync",
            "reactivate",
        ],
        payout: ["read", "list", "approve", "reject", "pay"],
        firm: ["read", "write"],
        broker: ["credentials"],
        kyc: ["write"],
    };
    const roleName = `all-${stamp}`;
    expect(
        (await put("/roles", { name: roleName, permissions: all }, admin)).ok
    ).toBe(true);

    async function create(prefix: string, role: string) {
        const email = `${prefix}${stamp}@example.com`;
        const res = await put(
            "/users",
            { email, name: prefix, password: "password12", role },
            admin
        );
        expect(res.ok).toBe(true);
        const { id } = (await res.json()) as { id: string };
        const session = cookie(
            await post("/auth/sign-in/email", {
                email,
                password: "password12",
            })
        );
        return { id, session };
    }
    const second = await create("second", "admin");
    const rootA = await create("rootA", roleName);
    const rootB = await create("rootB", roleName);

    // Leave exactly two unbanned Admins: the bootstrap one and `second`.
    const others = (
        (await (
            await fetch(`${base}/users?role=admin&banned=false&pageSize=100`, {
                headers: {
                    origin: new URL(base).origin,
                    "idempotency-key": crypto.randomUUID(),
                    cookie: admin,
                },
            })
        ).json()) as Listed
    ).data.filter((u) => u.id !== adminId && u.id !== second.id);
    for (const u of others) {
        // biome-ignore lint/performance/noAwaitInLoops: one ban at a time; concurrent bans race the last-Admin guard
        expect((await put(`/users/${u.id}/ban`, undefined, admin)).ok).toBe(
            true
        );
    }

    const statuses = await Promise.all([
        put(`/users/${adminId}/ban`, undefined, rootA.session),
        put(`/users/${second.id}/ban`, undefined, rootB.session),
    ]).then((rs) => rs.map((r) => r.status).sort());
    expect(statuses).toEqual([200, 409]);

    await Promise.all(
        [adminId, second.id, ...others.map((u) => u.id)].map((id) =>
            put(`/users/${id}/unban`, undefined, rootA.session)
        )
    );
});
