export interface D1Meta {
  duration?: number;
  changes?: number;
  last_row_id?: number;
  served_by?: string;
}

export interface D1Result<T = Record<string, unknown>> {
  results: T[];
  success: boolean;
  meta: D1Meta;
}

export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(colName?: string): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>;
  run(): Promise<D1Result>;
}

export interface D1Database {
  prepare(query: string): D1PreparedStatement;
  batch<T = Record<string, unknown>>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]>;
  exec(query: string): Promise<{ count: number; duration: number }>;
}

export interface R2ObjectMeta {
  key: string;
  size: number;
  etag?: string;
  httpMetadata?: {
    contentType?: string;
    contentDisposition?: string;
  };
  customMetadata?: Record<string, string>;
}

export interface R2ObjectBody extends R2ObjectMeta {
  body: ReadableStream<Uint8Array>;
  arrayBuffer(): Promise<ArrayBuffer>;
  text(): Promise<string>;
}

export interface R2PutOptions {
  httpMetadata?: {
    contentType?: string;
    contentDisposition?: string;
  };
  customMetadata?: Record<string, string>;
}

export interface R2Bucket {
  get(key: string): Promise<R2ObjectBody | null>;
  head(key: string): Promise<R2ObjectMeta | null>;
  put(
    key: string,
    value: ArrayBuffer | ArrayBufferView | ReadableStream<Uint8Array> | string | Blob,
    options?: R2PutOptions
  ): Promise<R2ObjectMeta>;
  delete(keys: string | string[]): Promise<void>;
}

export interface Fetcher {
  fetch(input: Request | string, init?: RequestInit): Promise<Response>;
}

export interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException(): void;
}

export interface WorkerEnv {
  DB: D1Database;
  STORAGE: R2Bucket;
  ASSETS?: Fetcher;
  APP_ENV?: string;
  APP_URL?: string;
  BOOTSTRAP_ADMIN_EMAIL?: string;
  NON_GOOGLE_SIGNIN_DOMAINS?: string;
  CF_ACCESS_TEAM_DOMAIN?: string;
  CF_ACCESS_AUD?: string;
  CF_SESSION_SECRET?: string;
  CF_SECRET_ENCRYPTION_KEY?: string;
  PW_CREDENTIAL_ENCRYPTION_KEY?: string;
  GEMINI_API_KEY?: string;
}
