# Auth

Who is making this request? Authentication is a pluggable provider on the panel; three ship, and the contract is one function if you need your own. (Whether they _may_ do it is authorization — `docs/AUTHORIZATION.md`. Portal tokens are a third, separate lane — `docs/PORTAL.md`.)

## The contract

```ts
interface Principal {
  id: string;
  email?: string;
  name?: string;
  roles?: string[];
  metadata?: Record<string, unknown>;
}

interface AuthProvider {
  authenticate(request: Request): Promise<Principal | Response | null>;
}
```

Return a `Principal` to admit, a `Response` to short-circuit (e.g. a `401` challenge), or `null` for "not authenticated" (the handler answers 401).

## Bundled providers

### `@xtandard/webhooks/auth/none` (default)

```ts
import { noAuth, ANONYMOUS_PRINCIPAL } from "@xtandard/webhooks/auth/none";
```

Everyone is `anonymous`. The default so the five-minute quickstart works — put anything internet-reachable behind real auth.

### `@xtandard/webhooks/auth/basic`

```ts
import { basicAuth, hashPassword } from "@xtandard/webhooks/auth/basic";

const auth = basicAuth({
  users: [{ username: "ops", passwordHash: await hashPassword("s3cret"), roles: ["admin"] }],
});
```

HTTP Basic with scrypt password hashes (never plaintext at rest), timing-safe verification, and a proper `WWW-Authenticate` challenge. Pair with `AUTH_MODE=basic` + `AUTH_USERNAME`/`AUTH_PASSWORD_HASH` on the CLI/standalone. `AUTH_MODE` accepts only `none` (the default, also when empty) or `basic`; any other value (e.g. a typo like `basci`) is rejected at startup rather than falling back to an open panel.

### `@xtandard/webhooks/auth/delegated`

```ts
import { delegatedAuth } from "@xtandard/webhooks/auth/delegated";

const auth = delegatedAuth({
  async authenticate(request) {
    const session = await myApp.getSession(request); // your cookie/JWT/IdP
    return session ? { id: session.userId, email: session.email, roles: session.roles } : null;
  },
});
```

The integration point for the auth your app already has — the panel never sees credentials, only your resolved principal.

#### Reusing the principal your framework already resolved

`authenticate(request, ctx, context)` also receives the framework context the request arrived with, so a user your middleware already loaded is reused instead of looked up again:

| Mount                                                            | `ctx`                                                          |
| ---------------------------------------------------------------- | -------------------------------------------------------------- |
| `webhooksElysia()` (`/elysia`, `/elysia2`)                       | Elysia's handler context, with what `derive` / `resolve` added |
| `webhooksPanel()` from `/hono`                                   | `c`: read `c.get("user")`, `c.var`                             |
| `webhooksPanel()` from `/express`                                | `req`: `req.user` (passport), `req.res.locals`                 |
| `webhooksPanel()` from `/bun`, Elysia `.mount()`, a bare `fetch` | `undefined`                                                    |

`context` is `{ adapter, ctx }`, for a provider shared by several frameworks. Type `ctx` with the generic:

```ts
import { delegatedAuth } from "@xtandard/webhooks/auth/delegated";

type User = { id: string; roles: string[] } | null;

// Elysia: derive the user once, before the typed plugin
const app = new Elysia()
  .derive(async ({ headers }) => ({ user: await sessionUser(headers.cookie) }))
  .use(
    webhooksElysia({
      prefix: "/webhooks",
      storage,
      auth: delegatedAuth<{ user: User }>({ authenticate: (_request, ctx) => ctx?.user ?? null }),
    }),
  );

// Hono: a middleware sets it
app.use(async (c, next) => {
  c.set("user", await sessionUser(c));
  await next();
});
const honoAuth = delegatedAuth<Context<{ Variables: { user: User } }>>({
  authenticate: (_request, c) => c?.get("user") ?? null,
});

// Express: passport's req.user, or res.locals
const expressAuth = delegatedAuth<express.Request>({
  authenticate: (_request, req) => req?.user ?? req?.res?.locals.user ?? null,
});
```

A one-argument `authenticate(request)` keeps working. With `ctx` undefined (the mounts in the last row), resolve from the `Request`, or use the `.wrap()` recipe in [Adapters](ADAPTERS.md#request-context-with-wrap). If you build the `Request` for the panel yourself (your own Node bridge), attach the context with `setRequestContext` from `@xtandard/kit/adapters/node`:

```ts
import { setRequestContext, toWebRequest } from "@xtandard/kit/adapters/node";

const request = setRequestContext(await toWebRequest(req), { adapter: "node", ctx: req });
const response = await webhooks.fetch(request);
```

## Wiring

```ts
webhooksPanel({
  storage,
  auth, // AuthProvider
  authorization, // see docs/AUTHORIZATION.md
  portal: { secret }, // optional third lane, see docs/PORTAL.md
});
```

Order of evaluation per request: a presented `whpt_` bearer token wins (and, if invalid, fails closed with 401 — it never falls back to host auth); otherwise your `auth` provider runs; public routes (`/config`, `/api/openapi.json`, `/api/event-types.json`, static UI assets) skip auth entirely.
