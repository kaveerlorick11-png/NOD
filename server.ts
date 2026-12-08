import 'dotenv/config';
import express from 'express';
import type { Request, Response } from 'express';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createNodeD1Database, createNodeR2Bucket } from './server/nodeAdapters';
import { handleApiRequest } from './worker/apiApp';
import type { WorkerEnv } from './worker/env';

const PORT = Number(process.env.PORT || 3000);

const WINDOWS_EXE_TEMPLATE_PATHS = [
  path.resolve(process.cwd(), 'desktop', 'nod-midp-launcher-template.exe'),
  path.resolve(process.cwd(), 'public', 'downloads', 'Nicholas_ODwyer_MIDP_Setup.exe'),
];
const URL_SLOT_PREFIX = Buffer.from('NOD_MIDP_URL_SLOT=', 'ascii');
const URL_SLOT_CAPACITY = 512;

function resolveSafeAppOrigin(rawCandidate: string | undefined, req: Request): string {
  const candidates = [
    rawCandidate,
    process.env.APP_URL,
    req.get('origin'),
    req.get('referer'),
    req.get('host') ? `${req.protocol}://${req.get('host')}` : undefined,
  ];
  for (const item of candidates) {
    if (!item) continue;
    try {
      const parsed = new URL(item.trim());
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return parsed.origin;
      }
    } catch {
      // try next candidate
    }
  }
  return 'http://localhost:3000';
}

function patchWindowsExeUrl(templateBuf: Buffer, appOrigin: string): Buffer {
  const out = Buffer.from(templateBuf);
  const slotIdx = out.indexOf(URL_SLOT_PREFIX);
  if (slotIdx >= 0 && slotIdx + URL_SLOT_CAPACITY <= out.length) {
    const valueStart = slotIdx + URL_SLOT_PREFIX.length;
    const maxValueBytes = URL_SLOT_CAPACITY - URL_SLOT_PREFIX.length - 1;
    out.fill(0, valueStart, slotIdx + URL_SLOT_CAPACITY);
    const urlBytes = Buffer.from(appOrigin.slice(0, maxValueBytes), 'utf8');
    urlBytes.copy(out, valueStart, 0, Math.min(urlBytes.length, maxValueBytes));
  }
  if (out.length >= 0x40 && out.toString('ascii', 0, 2) === 'MZ') {
    const peOffset = out.readUInt32LE(0x3c);
    const checksumOffset = peOffset + 24 + 64;
    if (peOffset > 0 && checksumOffset + 4 <= out.length) {
      out.writeUInt32LE(0, checksumOffset);
      let sum = 0;
      const len = out.length;
      for (let i = 0; i + 1 < len; i += 2) {
        if (i === checksumOffset || i === checksumOffset + 2) continue;
        sum += out.readUInt16LE(i);
        sum = (sum & 0xffff) + (sum >>> 16);
      }
      if (len % 2 === 1) {
        sum += out[len - 1];
        sum = (sum & 0xffff) + (sum >>> 16);
      }
      sum = (sum & 0xffff) + (sum >>> 16);
      const finalChecksum = (sum + len) >>> 0;
      out.writeUInt32LE(finalChecksum, checksumOffset);
    }
  }
  return out;
}

function buildWorkerEnv(): WorkerEnv {
  const dataRoot = path.resolve(process.cwd(), '.nod-cf-data');
  const sqlitePath = path.join(dataRoot, 'information-management-db.sqlite');
  const r2Dir = path.join(dataRoot, 'r2-information-management-files');
  const migrationsDir = path.resolve(process.cwd(), 'migrations');
  const migrationFiles = fsSync
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();
  const migrationSql = migrationFiles
    .map((file) => fsSync.readFileSync(path.join(migrationsDir, file), 'utf8'))
    .join('\n;\n');

  return {
    DB: createNodeD1Database(sqlitePath, migrationSql),
    STORAGE: createNodeR2Bucket(r2Dir),
    APP_ENV: process.env.APP_ENV || process.env.NODE_ENV || 'development',
    APP_URL: process.env.APP_URL,
    BOOTSTRAP_ADMIN_EMAIL: process.env.BOOTSTRAP_ADMIN_EMAIL || 'kaveerlorick11@gmail.com',
    NON_GOOGLE_SIGNIN_DOMAINS: process.env.NON_GOOGLE_SIGNIN_DOMAINS || 'nodwyer.com',
    CF_ACCESS_TEAM_DOMAIN: process.env.CF_ACCESS_TEAM_DOMAIN,
    CF_ACCESS_AUD: process.env.CF_ACCESS_AUD,
    CF_SESSION_SECRET: process.env.CF_SESSION_SECRET || 'nod-local-dev-session-secret-change-in-cloudflare',
    CF_SECRET_ENCRYPTION_KEY: process.env.CF_SECRET_ENCRYPTION_KEY || process.env.PW_CREDENTIAL_ENCRYPTION_KEY || 'nod-local-dev-vault-key-change-in-cloudflare',
    PW_CREDENTIAL_ENCRYPTION_KEY: process.env.PW_CREDENTIAL_ENCRYPTION_KEY,
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
  };
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

  const workerEnv = buildWorkerEnv();

  app.get('/api/download/windows-exe', async (req: Request, res: Response) => {
    try {
      let templateBuf: Buffer | null = null;
      for (const candidatePath of WINDOWS_EXE_TEMPLATE_PATHS) {
        try {
          templateBuf = await fs.readFile(candidatePath);
          break;
        } catch {
          // try next path
        }
      }
      if (!templateBuf) {
        res.status(404).json({ error: 'Windows installer binary not found.' });
        return;
      }
      const requestedUrl = typeof req.query.url === 'string' ? req.query.url : undefined;
      const safeOrigin = resolveSafeAppOrigin(requestedUrl, req);
      const patchedExe = patchWindowsExeUrl(templateBuf, safeOrigin);

      res.setHeader('Content-Type', 'application/vnd.microsoft.portable-executable');
      res.setHeader('Content-Disposition', 'attachment; filename="Nicholas_ODwyer_MIDP_Setup.exe"');
      res.setHeader('Content-Length', String(patchedExe.length));
      res.setHeader('Cache-Control', 'no-store');
      res.send(patchedExe);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to prepare Windows .exe installer.',
      });
    }
  });

  // Delegate all /api/* routes to the shared Cloudflare Workers API handler
  app.use('/api', express.raw({ type: '*/*', limit: '30mb' }), async (req: Request, res: Response) => {
    try {
      const origin = `${req.protocol}://${req.get('host') || `localhost:${PORT}`}`;
      const fullUrl = new URL(req.originalUrl || req.url, origin).toString();
      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) {
        if (Array.isArray(v)) {
          for (const item of v) headers.append(k, item);
        } else if (v !== undefined) {
          headers.set(k, String(v));
        }
      }

      const method = req.method.toUpperCase();
      const hasBody = method !== 'GET' && method !== 'HEAD';
      let rawBody: BodyInit | undefined;
      if (hasBody && Buffer.isBuffer(req.body)) {
        rawBody = new Uint8Array(req.body);
      } else if (hasBody && typeof req.body === 'string') {
        rawBody = req.body;
      }

      const webReq = new Request(fullUrl, {
        method,
        headers,
        body: rawBody,
      });

      const webResp = await handleApiRequest(webReq, workerEnv);
      res.status(webResp.status);
      webResp.headers.forEach((value, key) => {
        res.setHeader(key, value);
      });
      const arr = new Uint8Array(await webResp.arrayBuffer());
      res.send(Buffer.from(arr));
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Server API error.',
      });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    const assetsDir = path.join(distDir, 'assets');
    app.use(
      '/assets',
      express.static(assetsDir, {
        maxAge: '1y',
        immutable: true,
      })
    );
    app.use(express.static(distDir, { index: false }));
    app.get('*', (_req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(
      `Nicholas O'Dwyer Cloudflare-ready MIDP server listening on http://0.0.0.0:${PORT}`
    );
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
