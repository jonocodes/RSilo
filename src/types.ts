import type { Context as HonoContext, Next as HonoNext } from 'hono';
import type { R2Bucket, RateLimit, WorkerVersionMetadata } from '@cloudflare/workers-types/2023-07-01';
import type { InstanceConfig } from './config';

export interface AppEnv {
  /**
   * R2 bucket. Unused, and may be absent, when the S3_* vars are set (ADR-0005).
   * Offline (server-offline.ts) and in tests it is a StorageInterface instead.
   */
  STORAGE?: R2Bucket | StorageInterface;
  /** Always bound in a deployed Worker; routes answer 503 without it (dev mode tolerates its absence). */
  DB?: D1Database;
  STORAGE_LIMITER?: RateLimit;
  PUBLIC_LIMITER?: RateLimit;
  TOKEN_LIMITER?: RateLimit;
  /** Which Worker Version is running; its tag is the commit `bun run deploy` built (services/build-info.ts). */
  CF_VERSION_METADATA?: WorkerVersionMetadata;
  RSILO_DEV_MODE?: string;
  /** Dev mode only: email of the local dev identity. Defaults to OWNER_EMAIL. */
  RSILO_DEV_EMAIL?: string;
  /** "off" disables the dev identity. The offline server sets it when it listens beyond loopback. */
  RSILO_DEV_IDENTITY?: string;
  /** The one Account this Instance serves. Optional; defaults to "me" ("alice" in dev mode). */
  ACCOUNT_USERNAME?: string;
  /** The Owner's email as Cloudflare Access reports it. The only required setting; gates /account only. */
  OWNER_EMAIL?: string;
  /** Canonical origin for advertised URLs (e.g. a custom domain). Optional; defaults to the request's origin. */
  PUBLIC_BASE_URL?: string;
  MAX_OBJECT_SIZE_BYTES?: string;
  /** S3-compatible storage instead of R2 (ADR-0005). All but S3_REGION are required once any is set. */
  S3_ENDPOINT?: string;
  S3_BUCKET?: string;
  S3_REGION?: string;
  S3_ACCESS_KEY_ID?: string;
  /** The only secret RSilo reads; set with `wrangler secret put`, never in [vars]. */
  S3_SECRET_ACCESS_KEY?: string;
}

/**
 * A precondition on a write. `ifMatch` is a stored object's ETag, as head()
 * returns it (quoted or not); `ifNoneMatch: '*'` means "only if absent".
 */
export interface WriteCondition {
  ifMatch?: string;
  ifNoneMatch?: '*';
}

/** A byte range of an object: `length` bytes starting at `offset`. */
export interface StorageGetOptions {
  range?: { offset: number; length: number };
}

export interface StorageInterface {
  /** With `options.range` only those bytes are returned; metadata.contentLength stays the full size. */
  get(key: string, options?: StorageGetOptions): Promise<{ body: ArrayBuffer | ReadableStream<Uint8Array>; metadata: { contentType: string; contentLength: number; etag: string; lastModified?: string } } | null>;
  /**
   * Stores the object and returns its ETag. A condition is enforced only
   * where the backend can check it in the same operation as the write: then,
   * if it does not hold, nothing is stored and PreconditionFailedError
   * (services/storage-errors.ts) is thrown. R2Storage and LocalStorage
   * enforce it; S3Storage ignores it (see s3.ts), so callers check first, as
   * quota-storage.ts does.
   */
  put(key: string, body: ArrayBuffer, contentType: string, condition?: WriteCondition): Promise<string>;
  /** Deletes the object (a no-op when absent); a condition as put(), enforced by LocalStorage only. */
  delete(key: string, condition?: { ifMatch: string }): Promise<void>;
  head(key: string): Promise<{ contentType: string; contentLength: number; etag: string; lastModified?: string } | null>;
  /** Every object whose key starts with `prefix`, in key order; with `limit`, only the first that many. */
  list(prefix: string, options?: { limit?: number }): Promise<{ objects: { key: string; size: number; etag: string; contentType?: string; lastModified?: string }[] }>;
}

/** Request-scoped values that middleware sets (c.set) for later handlers (c.get). */
export interface AppVariables {
  /** Set by requireInstanceConfig() or requireOwner() (middleware/). */
  instance: InstanceConfig;
  /** Set by requireOwner(): the signed-in Owner's email. */
  ownerEmail: string;
  /** Set only by the consent page: an extra origin its CSP form-action allows (routes/account.ts). */
  formActionOrigin?: string;
}

/** The Hono environment of every app, router and middleware: `new Hono<HonoEnv>()`. */
export interface HonoEnv {
  Bindings: AppEnv;
  Variables: AppVariables;
}

export type Context = HonoContext<HonoEnv>;
export type Next = HonoNext;
