// A consumer's view of the published types: objects built from the root entry
// (and its sibling subpaths) must be accepted by the `/elysia2` API, and the API
// must hand back the root entry's types. Resolves `@xtandard/webhooks` through
// package.json `exports` to `dist`, so it runs after the build
// (`build:consumer-types`).
//
// `WebhooksCore` is an interface, so a second copy of it in `dist/types-elysia2`
// would still be assignable. The augmentation below brands the root entry's
// declaration only; a copy lacks the brand, and `handler.core` stops being a
// root `WebhooksCore`.
import { Elysia } from "elysia";
import { createWebhooksCore, type WebhooksCore } from "@xtandard/webhooks";
import { noAuth } from "@xtandard/webhooks/auth/none";
import { webhooksElysia, webhooksPanel } from "@xtandard/webhooks/elysia2";
import { createMemoryStorage } from "@xtandard/webhooks/storage/memory";

declare module "@xtandard/webhooks" {
  interface WebhooksCore {
    readonly __rootEntryDeclaration: true;
  }
}

const storage = createMemoryStorage();
const core: WebhooksCore = createWebhooksCore({ storage });

const plugin = webhooksElysia({ core, storage, auth: noAuth(), dispatcher: false });
const handler = webhooksPanel({ core, storage, auth: noAuth(), dispatcher: false });

// The handler hands back the same core type the root entry exports.
const sameCore: WebhooksCore = handler.core;

new Elysia().use(plugin).mount("/webhooks", handler);

export { sameCore };
