/**
 * `@xtandard/webhooks` — self-hosted, embeddable, Standard Webhooks-compliant
 * outbound-webhooks control plane.
 *
 * The root export: the core and its types (also on `/core` and `/schema`),
 * the dispatcher, the panel's web-standard fetch handler, signing (also on
 * `/signing`), portal tokens, the hooks contract, and the auth/authorization
 * contracts. Storage adapters, auth providers, framework adapters and the
 * React embeds are separate subpaths with optional peer dependencies.
 *
 * Import from `@xtandard/webhooks`.
 *
 * @module webhooks
 */

export * from "./schema.ts";
export * from "./core.ts";
export {
  createDispatcher,
  DEFAULT_RETRY_SCHEDULE,
  type Dispatcher,
  type DispatcherOptions,
} from "./dispatcher.ts";
export {
  activeSecrets,
  attemptDelivery,
  buildSignedRequest,
  DEFAULT_ATTEMPT_TIMEOUT_MS,
  DEFAULT_RESPONSE_BODY_LIMIT,
  type AttemptDeliveryInput,
  type AttemptOutcome,
  type BuildSignedRequestInput,
  type SignedRequest,
} from "./deliver.ts";
export {
  emitDelivery,
  type DeliveryErrorReporter,
  type DeliveryEvent,
  type DeliveryListener,
} from "./delivery-sink.ts";
export {
  HookDeniedError,
  defaultHookErrorReporter,
  normalizeHooks,
  runAfter,
  runBefore,
  type AfterEvent,
  type AfterEventType,
  type BeforeEvent,
  type BeforeEventType,
  type HookErrorReporter,
  type WebhooksHooks,
  type WebhooksHooksInput,
} from "./hooks/contract.ts";
export { VERSION } from "./version.ts";
export {
  SECRET_PREFIX,
  WebhookVerificationError,
  generateSecret,
  sign,
  signatureHeader,
  verify,
  type VerifyInput,
} from "./signing.ts";
export * as keys from "./keys.ts";
export { newId, idPattern, type IdPrefix } from "./id.ts";
export { durationToMs, parseDurationList } from "./duration.ts";
export {
  hasDeliveryQueue,
  isCompareAndSwap,
  isTransactional,
  isWatchable,
  requirePeer,
  type CompareAndSwapWebhooksStorage,
  type DeliveryQueueStorage,
  type StorageChangeEvent,
  type TransactionalWebhooksStorage,
  type WatchableWebhooksStorage,
  type WebhooksStorage,
} from "./storage/contract.ts";
export {
  pgListenNotify,
  withWatch,
  type PgNotificationClient,
  type WatchSubscribe,
} from "./storage/watch.ts";
export {
  KEY_REGEX,
  RESERVED_HEADERS,
  ValidationError,
  assertValid,
  validateApplication,
  validateEndpoint,
  validateEndpointUrl,
  validateEventType,
  type UrlPolicyOptions,
  type ValidationIssue,
  type ValidationResult,
} from "./validation.ts";

// Auth & authorization contracts (implement your own; providers live behind
// the auth/* and authorization/* subpath exports)
export type { AuthProvider, Principal } from "./auth/contract.ts";
export type {
  AuthorizationProvider,
  AuthorizeInput,
  WebhooksAction,
  WebhooksResource,
} from "./authorization/contract.ts";
export { isMutatingAction, MUTATING_ACTIONS } from "./authorization/contract.ts";

// Portal tokens (mint server-side, verify in the panel handler)
export {
  createPortalToken,
  PORTAL_TOKEN_PREFIX,
  PortalTokenError,
  verifyPortalToken,
  type PortalTokenOptions,
} from "./portal.ts";

// Server handler (the panel every framework adapter mounts)
export { createFetchHandler } from "./server/create-fetch-handler.ts";
export type {
  CreateFetchHandlerResult,
  WebhooksPanelOptions,
} from "./server/create-fetch-handler.ts";
export type { WebhooksCorsOptions, WebhooksCsrfOptions } from "./server/create-fetch-handler.ts";
export { DEFAULT_PORTAL_ACTIONS } from "./server/routes.ts";
export type { WebhooksPortalOptions } from "./server/routes.ts";
export { buildOpenApiDocument } from "./server/openapi.ts";
export type { OpenApiOptions } from "./server/openapi.ts";
