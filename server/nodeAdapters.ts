import crypto from 'node:crypto';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import type {
  D1Database,
  D1PreparedStatement,
  D1Result,
  R2Bucket,
  R2ObjectBody,
  R2ObjectMeta,
  R2PutOptions,
} from '../worker/env';

function normalizeBindParam(val: unknown): SQLInputValue {
  if (val === undefined || val === null) return null;
  if (typeof val === 'boolean') return val ? 1 : 0;
  if (typeof val === 'number' || typeof val === 'string' || typeof val === 'bigint') {
    return val;
  }
  if (val instanceof Uint8Array) return val;
  if (val instanceof ArrayBuffer) return new Uint8Array(val);
  return String(val);
}

class NodeD1PreparedStatement implements D1PreparedStatement {
  private readonly db: DatabaseSync;
  private readonly query: string;
  private readonly params: SQLInputValue[];

  constructor(db: DatabaseSync, query: string, params: SQLInputValue[] = []) {
    this.db = db;
    this.query = query;
    this.params = params;
  }

  bind(...values: unknown[]): D1PreparedStatement {
    return new NodeD1PreparedStatement(
      this.db,
      this.query,
      values.map(normalizeBindParam)
    );
  }

  async first<T = Record<string, unknown>>(colName?: string): Promise<T | null> {
    const stmt = this.db.prepare(this.query);
    const row = stmt.get(...this.params) as Record<string, unknown> | undefined;
    if (!row) return null;
    if (colName) {
      return (row[colName] as T) ?? null;
    }
    return row as T;
  }

  async all<T = Record<string, unknown>>(): Promise<D1Result<T>> {
    const start = performance.now();
    const stmt = this.db.prepare(this.query);
    const rows = stmt.all(...this.params) as T[];
    return {
      results: rows,
      success: true,
      meta: {
        duration: Math.max(0.01, performance.now() - start),
        changes: 0,
      },
    };
  }

  async run(): Promise<D1Result> {
    const start = performance.now();
    const stmt = this.db.prepare(this.query);
    const info = stmt.run(...this.params);
    return {
      results: [],
      success: true,
      meta: {
        duration: Math.max(0.01, performance.now() - start),
        changes: Number(info.changes || 0),
        last_row_id: Number(info.lastInsertRowid || 0),
      },
    };
  }
}

export function createNodeD1Database(sqlitePath: string, migrationSql: string): D1Database {
  if (sqlitePath !== ':memory:') {
    fsSync.mkdirSync(path.dirname(sqlitePath), { recursive: true });
  }
  const db = new DatabaseSync(sqlitePath);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  db.exec(migrationSql);

  return {
    prepare(query: string): D1PreparedStatement {
      return new NodeD1PreparedStatement(db, query);
    },
    async batch<T = Record<string, unknown>>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]> {
      const results: D1Result<T>[] = [];
      db.exec('BEGIN IMMEDIATE;');
      try {
        for (const s of statements) {
          const nodeStmt = s as NodeD1PreparedStatement;
          const q = (nodeStmt as unknown as { query: string }).query.trim().toUpperCase();
          if (q.startsWith('SELECT') || q.startsWith('PRAGMA') || q.startsWith('WITH')) {
            results.push(await nodeStmt.all<T>());
          } else {
            results.push((await nodeStmt.run()) as unknown as D1Result<T>);
          }
        }
        db.exec('COMMIT;');
        return results;
      } catch (err) {
        try {
          db.exec('ROLLBACK;');
        } catch {
          // ignore rollback errors
        }
        throw err;
      }
    },
    async exec(query: string): Promise<{ count: number; duration: number }> {
      const start = performance.now();
      db.exec(query);
      return {
        count: 1,
        duration: Math.max(0.01, performance.now() - start),
      };
    },
  };
}

function resolveSafeBucketPath(rootDir: string, key: string): string {
  const cleanKey = String(key || '').replace(/^\/+/, '');
  const resolvedRoot = path.resolve(rootDir);
  const resolvedTarget = path.resolve(resolvedRoot, cleanKey);
  if (resolvedTarget !== resolvedRoot && !resolvedTarget.startsWith(`${resolvedRoot}${path.sep}`)) {
    throw new Error('Invalid storage object key.');
  }
  return resolvedTarget;
}

async function toUint8Array(
  value: ArrayBuffer | ArrayBufferView | ReadableStream<Uint8Array> | string | Blob
): Promise<Uint8Array> {
  if (typeof value === 'string') {
    return new TextEncoder().encode(value);
  }
  if (value instanceof Uint8Array) {
    return value;
  }
  if (ArrayBuffer.isView(value)) {
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  }
  if (value instanceof ArrayBuffer) {
    return new Uint8Array(value);
  }
  if (typeof Blob !== 'undefined' && value instanceof Blob) {
    return new Uint8Array(await value.arrayBuffer());
  }
  const reader = (value as ReadableStream<Uint8Array>).getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value: chunk } = await reader.read();
    if (done) break;
    if (chunk) {
      chunks.push(chunk);
      total += chunk.byteLength;
    }
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.byteLength;
  }
  return merged;
}

export function createNodeR2Bucket(rootDir: string): R2Bucket {
  fsSync.mkdirSync(rootDir, { recursive: true });

  return {
    async head(key: string): Promise<R2ObjectMeta | null> {
      const filePath = resolveSafeBucketPath(rootDir, key);
      try {
        const stat = await fs.stat(filePath);
        const metaRaw = await fs.readFile(`${filePath}.meta.json`, 'utf8').catch(() => '{}');
        const meta = JSON.parse(metaRaw) as Partial<R2ObjectMeta>;
        return {
          key,
          size: stat.size,
          etag: meta.etag,
          httpMetadata: meta.httpMetadata,
          customMetadata: meta.customMetadata,
        };
      } catch {
        return null;
      }
    },

    async get(key: string): Promise<R2ObjectBody | null> {
      const filePath = resolveSafeBucketPath(rootDir, key);
      try {
        const buf = await fs.readFile(filePath);
        const metaRaw = await fs.readFile(`${filePath}.meta.json`, 'utf8').catch(() => '{}');
        const meta = JSON.parse(metaRaw) as Partial<R2ObjectMeta>;
        const bytes = new Uint8Array(buf);
        const body = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(bytes);
            controller.close();
          },
        });
        return {
          key,
          size: bytes.byteLength,
          etag: meta.etag,
          httpMetadata: meta.httpMetadata,
          customMetadata: meta.customMetadata,
          body,
          async arrayBuffer() {
            return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
          },
          async text() {
            return new TextDecoder().decode(bytes);
          },
        };
      } catch {
        return null;
      }
    },

    async put(
      key: string,
      value: ArrayBuffer | ArrayBufferView | ReadableStream<Uint8Array> | string | Blob,
      options?: R2PutOptions
    ): Promise<R2ObjectMeta> {
      const filePath = resolveSafeBucketPath(rootDir, key);
      await fs.mkdir(path.dirname(filePath), { recursive: true });
      const bytes = await toUint8Array(value);
      const etag = crypto.createHash('md5').update(bytes).digest('hex');
      await fs.writeFile(filePath, bytes);
      const meta: R2ObjectMeta = {
        key,
        size: bytes.byteLength,
        etag,
        httpMetadata: options?.httpMetadata,
        customMetadata: options?.customMetadata,
      };
      await fs.writeFile(`${filePath}.meta.json`, JSON.stringify(meta), 'utf8');
      return meta;
    },

    async delete(keys: string | string[]): Promise<void> {
      const list = Array.isArray(keys) ? keys : [keys];
      for (const k of list) {
        if (!k) continue;
        try {
          const filePath = resolveSafeBucketPath(rootDir, k);
          await fs.unlink(filePath).catch(() => undefined);
          await fs.unlink(`${filePath}.meta.json`).catch(() => undefined);
        } catch {
          // ignore invalid or missing files
        }
      }
    },
  };
}
