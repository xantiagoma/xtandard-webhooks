# Deployment

The three shapes (ADR 0002 / ARCHITECTURE.md), the standalone image, the full env contract, and the security posture you must read before going to production.

## Shapes

1. **Embedded** — panel + dispatcher inside your app (`webhooksPanel({ storage })`). One process, nothing extra to operate. With several app replicas, either give exactly one the dispatcher (`dispatcher: false` on the rest) or use claim-safe storage (redis `claimDue` / CAS-capable) so all may dispatch.
2. **Split worker** — the app publishes only (`dispatcher: false`); a worker runs `xtandard-webhooks dispatch` against the same storage. Keeps webhook egress off your web tier.
3. **Standalone** — the Docker image serves panel + dispatcher; apps publish over the API.

## Standalone / Docker

```sh
docker run -p 3000:3000 \
  -e STORAGE_DRIVER=redis -e REDIS_URL=redis://redis:6379 \
  -e AUTH_MODE=basic -e AUTH_USERNAME=ops -e AUTH_PASSWORD_HASH='<scrypt hash>' \
  -e PORTAL_SECRET='<random string>' \
  ghcr.io/xantiagoma/xtandard-webhooks
```

`/healthcheck` answers 200 for orchestrator probes. `examples/standalone-docker/` has a compose file; `examples/postgres-redis/` shows the split-plane setup.

## Environment variables (CLI `serve`/`dispatch` and the image)

| Variable                                                                                                                         | Meaning                                                                                   | Default                                                                 |
| -------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `STORAGE_DRIVER` / `QUEUE_STORAGE_DRIVER`                                                                                        | `memory` `file` `redis` `postgres` `mongodb` `sqlite` `libsql`; anything else is an error | `file` (standalone: `memory`) / same as storage                         |
| `REDIS_URL`, `STORAGE_PREFIX`/`QUEUE_PREFIX`                                                                                     | redis connection + key prefix                                                             | —                                                                       |
| `DATABASE_URL` or `POSTGRES_URL`, `{STORAGE,QUEUE}_PG_TABLE`                                                                     | postgres                                                                                  | table `xtandard_webhooks_{storage,queue}`                               |
| `MONGO_URL`, `MONGO_DB`, `{STORAGE,QUEUE}_MONGO_COLLECTION`                                                                      | mongodb                                                                                   | —                                                                       |
| `{STORAGE,QUEUE}_FILE_DIR`                                                                                                       | file driver dirs                                                                          | `./.webhooks/{storage,queue}`                                           |
| `{STORAGE,QUEUE}_SQLITE_PATH`, `{STORAGE,QUEUE}_SQLITE_TABLE`, `{STORAGE,QUEUE}_LIBSQL_URL` or `LIBSQL_URL`, `LIBSQL_AUTH_TOKEN` | sqlite / libsql                                                                           | `./.webhooks/{storage,queue}.sqlite` / `.db`, table `xtandard_webhooks` |
| `PORT`, `BASE_PATH`, `TITLE`, `LOGO_URL`                                                                                         | HTTP + branding                                                                           | `3000`, `/`, `@xtandard/webhooks`                                       |
| `READONLY`                                                                                                                       | mutations 403                                                                             | `false`                                                                 |
| `AUTH_MODE`, `AUTH_USERNAME`, `AUTH_PASSWORD_HASH` (or `AUTH_PASSWORD`), `AUTH_ROLE`                                             | `none`/`basic` (anything else is an error); the basic user's role                         | `none`; user `admin`, role `admin`                                      |
| `PORTAL_SECRET`                                                                                                                  | enables portal tokens                                                                     | off                                                                     |
| `DISPATCHER`                                                                                                                     | `0`/`false` disables the in-process dispatcher                                            | on                                                                      |
| `RETRY_SCHEDULE`                                                                                                                 | comma list, e.g. `0s,5s,5m,30m,2h,5h,10h`                                                 | Svix-compatible default                                                 |
| `MESSAGE_KEEP_LAST`/`MESSAGE_MAX_AGE`, `AUDIT_KEEP_LAST`/`AUDIT_MAX_AGE`                                                         | retention                                                                                 | off                                                                     |

An empty variable (`PORT=` in a `.env` file) counts as unset.

## Security posture — read this

- **Endpoint URLs and SSRF.** By default endpoint URLs must be `https` (localhost exempt for dev), may not carry credentials, and may not override the `webhook-*` headers. **There is no default SSRF egress protection beyond that**: an admin or portal user can register any URL, including ones that resolve into your private network, and the dispatcher will POST signed payloads at it. If untrusted parties can create endpoints (they can, via the portal), set `urlPolicy` with a real deny-list/allow-list for your network:

```ts
createWebhooksCore({
  storage,
  urlPolicy: (url) => !isPrivateAddress(new URL(url).hostname), // your resolver-aware check
});
```

- **Secrets at rest.** Endpoint signing secrets are stored in your storage backend **unencrypted** (like most self-hosted systems — the DB is the trust boundary). Encrypt the volume/DB, restrict `endpoint:read-secret` (viewers don't get it), and rotate on suspicion. An optional `secretCipher` hook for at-rest encryption is on the roadmap.
- **The panel is an admin surface.** `auth: none` is a quickstart default, not a deployment. Use basic/delegated auth + roles, or keep the panel off the public internet and expose only the portal.
- **CSRF is checked by default.** Cookie and Basic sessions make every panel mutation a cross-site request forgery target, so the panel refuses cross-site form-style requests. See [CSRF](#csrf) below.
- **Portal tokens are bearer credentials** — HTTPS only; rotation of `PORTAL_SECRET` is the revocation story (`docs/PORTAL.md`).
- **Cloudflare Workers**: the KV adapter works, but there is no long-lived process — schedule delivery with a cron trigger invoking `dispatcher.tick()`.

## CSRF

The panel checks every request other than `GET`, `HEAD` and `OPTIONS` before the admin API runs. **It is on by default.** A browser sends a cross-site request without a CORS preflight only when it is a _simple_ request: a `POST` with no `Content-Type` or a form one (`application/x-www-form-urlencoded`, `multipart/form-data`, `text/plain`). The panel's bodyless actions (rotate a secret, enable/disable/recover an endpoint, retry a delivery) and a forged form are exactly that, so such a request is refused with `403 { error, code: "CSRF" }` unless:

| Passes                                                                                           | Why                                          |
| ------------------------------------------------------------------------------------------------ | -------------------------------------------- |
| `Authorization` other than `Basic`: a portal token (`whpt_…`), a bearer token, an API key        | a browser never attaches one by itself       |
| a JSON body, `PUT`/`PATCH`/`DELETE`, or the `X-Xtandard-Csrf` header the bundled UI sends        | preflighted: a CORS layer allowed its origin |
| `Sec-Fetch-Site: same-origin` (or `none`), or `Origin` equal to the request host                 | same-origin                                  |
| `Origin` in `csrf.allowedOrigins`, or allowed by the panel's `cors.origin` (`"*"` trusts nobody) | you trust that origin                        |
| no `Origin` and no `Sec-Fetch-Site`                                                              | not a browser: curl, a backend, the CLI      |

```ts
webhooksPanel({
  storage,
  csrf: { allowedOrigins: ["https://app.example.com"] }, // or (origin) => boolean
  // csrf: false,                                        // or { enabled: false }: off
});
```

- **Same origin** (the panel mounted in your app, or the standalone server with its own SPA): nothing to do.
- **Behind a reverse proxy:** nothing to do for current browsers. For browsers without `Sec-Fetch-Site`, pass the public host as `Host` or `X-Forwarded-Host`.
- **A cross-origin `<WebhooksDashboard>` with cookies** (your app on `app.example.com`, the panel on `admin.example.com`): set the panel's `cors: { origin: ["https://app.example.com"], credentials: true }`; that origin is then trusted. If your framework handles CORS instead, the embed passes too: its bodyless `POST`s carry `X-Xtandard-Csrf` (v0.3.2 and later); with an older embed, list the origin in `csrf.allowedOrigins`.
- **The portal** authenticates with a `whpt_` bearer token, so it is never blocked.
- **Scripts and services:** send JSON, or a bearer token. A request with no `Origin` is never blocked.
- **Opting out:** `csrf: false`, only when something else already guards mutations (a gateway that checks `Origin`, an anti-CSRF token of your own, no browser access at all).

The inspecting receiver (`xtandard-webhooks listen`) and your own webhook intake are server-to-server and not affected.

## Operational checklist

- [ ] Real storage driver + backups (the message log and secrets live there)
- [ ] Auth + authorization on the panel; `PORTAL_SECRET` set only if the portal is used
- [ ] CSRF left on; a cross-origin embed's origin in `cors` or `csrf.allowedOrigins`
- [ ] `urlPolicy` if untrusted parties register endpoints
- [ ] Retention configured (`MESSAGE_*`/`AUDIT_*`) — message logs grow unboundedly otherwise
- [ ] `onDelivery` sink wired to metrics; `delivery.exhausted` hook wired to alerting
- [ ] One dispatcher per plain-KV storage; any number over redis/CAS storage
