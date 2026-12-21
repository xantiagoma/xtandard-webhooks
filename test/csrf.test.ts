import { describe, expect, test } from "vitest";
import { createPortalToken } from "../src/portal.ts";
import { createFetchHandler } from "../src/server/create-fetch-handler.ts";
import { createMemoryStorage } from "../src/storage/memory.ts";

type PanelOptions = Parameters<typeof createFetchHandler>[0];
type Panel = ReturnType<typeof createFetchHandler>;

const PORTAL_SECRET = "portal-secret-for-tests";
const EVIL = "https://evil.example";
const APP = "https://app.example.com";

const panel = (opts: Partial<PanelOptions> = {}): Panel =>
  createFetchHandler({
    storage: createMemoryStorage(),
    dispatcher: false,
    portal: { secret: PORTAL_SECRET },
    ...opts,
  } as PanelOptions);

const json = (method: string, path: string, body: unknown) =>
  new Request(`http://localhost${path}`, {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

/** App + one endpoint, seeded with JSON requests and no Origin (a server). */
async function seed(fetch: Panel["fetch"]): Promise<string> {
  await fetch(json("POST", "/api/applications", { key: "acme", name: "Acme" }));
  const res = await fetch(
    json("POST", "/api/applications/acme/endpoints", { url: "https://example.com/hooks" }),
  );
  return ((await res.json()) as { id: string }).id;
}

/** A bodyless POST, as a cross-site page can send one without a preflight. */
const rotate = (id: string, headers: Record<string, string>) =>
  new Request(`http://localhost/api/applications/acme/endpoints/${id}/rotate-secret`, {
    method: "POST",
    headers,
  });

const crossSite = { origin: EVIL, "sec-fetch-site": "cross-site" };

async function isCsrfBlock(res: Response): Promise<boolean> {
  if (res.status !== 403) return false;
  return ((await res.json()) as { code?: string }).code === "CSRF";
}

describe("panel CSRF check (on by default)", () => {
  test("blocks a cross-site bodyless POST", async () => {
    const { fetch } = panel();
    const id = await seed(fetch);
    expect(await isCsrfBlock(await fetch(rotate(id, crossSite)))).toBe(true);
  });

  test("blocks a cross-site form post", async () => {
    const { fetch } = panel();
    const res = await fetch(
      new Request("http://localhost/api/applications", {
        method: "POST",
        headers: { ...crossSite, "content-type": "application/x-www-form-urlencoded" },
        body: "key=evil&name=Evil",
      }),
    );
    expect(await isCsrfBlock(res)).toBe(true);
    const list = await fetch(new Request("http://localhost/api/applications"));
    expect(JSON.stringify(await list.json())).not.toContain("evil");
  });

  test("blocks a cross-site text/plain body carrying JSON", async () => {
    const { fetch } = panel();
    const res = await fetch(
      new Request("http://localhost/api/applications", {
        method: "POST",
        headers: { ...crossSite, "content-type": "text/plain" },
        body: JSON.stringify({ key: "evil", name: "Evil" }),
      }),
    );
    expect(await isCsrfBlock(res)).toBe(true);
  });

  test("passes same-origin, JSON, the UI's CSRF header and non-browser clients", async () => {
    const { fetch } = panel();
    const id = await seed(fetch);
    const passes = [
      rotate(id, { origin: "http://localhost", "sec-fetch-site": "same-origin" }),
      rotate(id, { origin: "http://localhost" }), // an older browser: Origin = host
      rotate(id, { ...crossSite, "x-xtandard-csrf": "1" }), // preflighted
      rotate(id, {}), // curl, a backend: no Origin
    ];
    for (const request of passes) expect((await fetch(request)).status).toBe(200);
    const created = await fetch(
      new Request("http://localhost/api/applications", {
        method: "POST",
        headers: { ...crossSite, "content-type": "application/json" },
        body: JSON.stringify({ key: "beta", name: "Beta" }),
      }),
    );
    expect(created.status).toBe(201);
  });

  test("passes a portal-token (bearer) request", async () => {
    const { fetch } = panel();
    const id = await seed(fetch);
    const token = await createPortalToken(PORTAL_SECRET, "acme");
    const res = await fetch(rotate(id, { ...crossSite, authorization: `Bearer ${token}` }));
    expect(await isCsrfBlock(res)).toBe(false);
  });

  test("trusts csrf.allowedOrigins and the panel's cors origins", async () => {
    for (const opts of [
      { csrf: { allowedOrigins: [APP] } },
      { csrf: { allowedOrigins: (origin: string) => origin === APP } },
      { cors: { origin: [APP], credentials: true } },
    ]) {
      const { fetch } = panel(opts);
      const id = await seed(fetch);
      const allowed = await fetch(rotate(id, { origin: APP, "sec-fetch-site": "cross-site" }));
      expect(allowed.status).toBe(200);
      expect(await isCsrfBlock(await fetch(rotate(id, crossSite)))).toBe(true);
    }
  });

  test("csrf: false and { enabled: false } turn it off", async () => {
    for (const csrf of [false, { enabled: false }] as const) {
      const { fetch } = panel({ csrf });
      const id = await seed(fetch);
      expect((await fetch(rotate(id, crossSite))).status).toBe(200);
    }
  });
});
