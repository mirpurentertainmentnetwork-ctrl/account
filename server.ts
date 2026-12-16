import 'dotenv/config';
import express from 'express';
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  isWhatsAppConfigured,
  sendWhatsAppOTP,
  verifyWhatsAppOTP,
} from './otp-automation.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3001;

interface FirebaseAppletConfig {
  projectId: string;
  appId?: string;
  apiKey?: string;
  authDomain?: string;
  firestoreDatabaseId?: string;
}

function loadFirebaseConfig(): FirebaseAppletConfig | null {
  try {
    const configPath = path.resolve(__dirname, 'firebase-applet-config.json');
    if (!fs.existsSync(configPath)) return null;
    const raw = fs.readFileSync(configPath, 'utf-8');
    const parsed = JSON.parse(raw) as FirebaseAppletConfig;
    if (!parsed.projectId) return null;
    return parsed;
  } catch {
    return null;
  }
}

interface JwkCache {
  keys: Record<string, crypto.JsonWebKey>;
  expiresAt: number;
}

let jwkCache: JwkCache | null = null;

async function getFirebasePublicKeys(): Promise<Record<string, crypto.JsonWebKey>> {
  const now = Date.now();
  if (jwkCache && jwkCache.expiresAt > now) {
    return jwkCache.keys;
  }
  const res = await fetch(
    'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'
  );
  if (!res.ok) {
    throw new Error(`Failed to fetch Firebase public keys (${res.status})`);
  }
  const cacheControl = res.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/);
  const ttlMs = maxAgeMatch ? Number(maxAgeMatch[1]) * 1000 : 300_000;
  const body = (await res.json()) as { keys?: Array<crypto.JsonWebKey & { kid?: string }> };
  const keys: Record<string, crypto.JsonWebKey> = {};
  for (const jwk of body.keys ?? []) {
    if (jwk.kid) keys[jwk.kid] = jwk;
  }
  jwkCache = { keys, expiresAt: now + ttlMs };
  return keys;
}

function base64UrlDecode(input: string): Buffer {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (normalized.length % 4)) % 4;
  return Buffer.from(normalized + '='.repeat(padLen), 'base64');
}

function base64UrlEncode(input: Buffer | string): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf-8') : input;
  return buf.toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

interface VerifiedFirebaseClaims {
  iss: string;
  aud: string;
  auth_time: number;
  user_id: string;
  sub: string;
  iat: number;
  exp: number;
  email?: string;
  email_verified?: boolean;
  name?: string;
  picture?: string;
  phone_number?: string;
  firebase?: {
    sign_in_provider?: string;
    identities?: Record<string, string[]>;
  };
}

async function verifyFirebaseIdToken(
  idToken: string,
  expectedProjectId: string
): Promise<VerifiedFirebaseClaims> {
  const parts = idToken.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed JWT token.');
  }
  const [headerB64, payloadB64, sigB64] = parts;
  const header = JSON.parse(base64UrlDecode(headerB64).toString('utf-8')) as {
    alg?: string;
    kid?: string;
  };
  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Unsupported token algorithm or missing key ID.');
  }
  const claims = JSON.parse(base64UrlDecode(payloadB64).toString('utf-8')) as VerifiedFirebaseClaims;
  const nowSec = Math.floor(Date.now() / 1000);
  if (!claims.exp || claims.exp <= nowSec) {
    throw new Error('Firebase ID token has expired.');
  }
  if (!claims.iat || claims.iat > nowSec + 300) {
    throw new Error('Firebase ID token issued-at timestamp is invalid.');
  }
  if (claims.aud !== expectedProjectId) {
    throw new Error('Token audience does not match Firebase projectId.');
  }
  if (claims.iss !== `https://securetoken.google.com/${expectedProjectId}`) {
    throw new Error('Token issuer does not match Firebase projectId.');
  }
  if (!claims.sub || typeof claims.sub !== 'string') {
    throw new Error('Token subject (uid) is missing.');
  }

  const keys = await getFirebasePublicKeys();
  const jwk = keys[header.kid];
  if (!jwk) {
    throw new Error('Signing key not found in Google JWK set.');
  }
  const publicKey = crypto.createPublicKey({ key: jwk, format: 'jwk' });
  const verified = crypto.verify(
    'RSA-SHA256',
    Buffer.from(`${headerB64}.${payloadB64}`, 'utf-8'),
    publicKey,
    base64UrlDecode(sigB64)
  );
  if (!verified) {
    throw new Error('Cryptographic signature verification failed.');
  }
  return claims;
}

interface ServiceAccountCreds {
  client_email: string;
  private_key: string;
  project_id?: string;
}

function getServiceAccount(): ServiceAccountCreds | null {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as ServiceAccountCreds;
    if (!parsed.client_email || !parsed.private_key) return null;
    return parsed;
  } catch {
    return null;
  }
}

function mintFirebaseCustomToken(uid: string, claims: Record<string, unknown> = {}): string | null {
  const sa = getServiceAccount();
  if (!sa) return null;
  const now = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const payload = base64UrlEncode(
    JSON.stringify({
      iss: sa.client_email,
      sub: sa.client_email,
      aud: 'https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit',
      iat: now,
      exp: now + 3600,
      uid,
      claims,
    })
  );
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(`${header}.${payload}`);
  const signature = base64UrlEncode(signer.sign(sa.private_key));
  return `${header}.${payload}.${signature}`;
}

interface QrSessionRecord {
  sessionId: string;
  readSecret: string;
  deviceLabel: string;
  status: 'pending' | 'approved' | 'expired';
  expiresAtMs: number;
  approvedByUid?: string;
  approvedByEmail?: string;
  approvedByName?: string;
  customToken?: string | null;
  requiresServiceAccountForCustomToken?: boolean;
}

const qrSessions = new Map<string, QrSessionRecord>();

function pruneExpiredQrSessions() {
  const now = Date.now();
  for (const [id, rec] of qrSessions.entries()) {
    if (rec.expiresAtMs < now) {
      qrSessions.delete(id);
    }
  }
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '100kb' }));

  app.get('/api/health', (_req, res) => {
    const cfg = loadFirebaseConfig();
    res.json({
      ok: true,
      firebaseConfigured: Boolean(cfg),
      projectId: cfg?.projectId ?? null,
      customTokenEnabled: Boolean(getServiceAccount()),
      whatsappConfigured: isWhatsAppConfigured(),
    });
  });

  app.post('/api/whatsapp/send-otp', async (req, res) => {
    try {
      const phoneNumber = typeof req.body?.phoneNumber === 'string' ? req.body.phoneNumber : '';
      const result = await sendWhatsAppOTP(phoneNumber);
      res.json(result);
    } catch (err) {
      const status =
        typeof (err as { statusCode?: number })?.statusCode === 'number'
          ? (err as { statusCode: number }).statusCode
          : 500;
      res.status(status).json({
        error: err instanceof Error ? err.message : 'Failed to send WhatsApp OTP.',
      });
    }
  });

  app.post('/api/whatsapp/verify-otp', (req, res) => {
    try {
      const phoneNumber = typeof req.body?.phoneNumber === 'string' ? req.body.phoneNumber : '';
      const otp = typeof req.body?.otp === 'string' ? req.body.otp : '';
      const result = verifyWhatsAppOTP(phoneNumber, otp);
      res.json(result);
    } catch (err) {
      const status =
        typeof (err as { statusCode?: number })?.statusCode === 'number'
          ? (err as { statusCode: number }).statusCode
          : 400;
      res.status(status).json({
        error: err instanceof Error ? err.message : 'WhatsApp OTP verification failed.',
      });
    }
  });

  app.post('/api/sso/verify', async (req, res) => {
    try {
      const cfg = loadFirebaseConfig();
      if (!cfg) {
        res.status(503).json({ error: 'Firebase not configured on server.' });
        return;
      }
      const token = typeof req.body?.token === 'string' ? req.body.token : '';
      if (!token) {
        res.status(400).json({ error: 'Missing token in request body.' });
        return;
      }
      const claims = await verifyFirebaseIdToken(token, cfg.projectId);
      res.json({ valid: true, claims });
    } catch (err) {
      res.status(401).json({
        valid: false,
        error: err instanceof Error ? err.message : 'Token verification failed.',
      });
    }
  });

  app.post('/api/sso/custom-token', async (req, res) => {
    try {
      const cfg = loadFirebaseConfig();
      if (!cfg) {
        res.status(503).json({ error: 'Firebase not configured on server.' });
        return;
      }
      const authHeader = req.headers.authorization || '';
      const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      if (!token) {
        res.status(401).json({ error: 'Missing Bearer Firebase ID Token.' });
        return;
      }
      const claims = await verifyFirebaseIdToken(token, cfg.projectId);
      const customToken = mintFirebaseCustomToken(claims.sub, {
        domain: 'socializor.xyz',
        ssoProvider: 'account.socializor.xyz',
      });
      if (!customToken) {
        res.status(503).json({
          error:
            'FIREBASE_SERVICE_ACCOUNT_JSON is not configured in server secrets. ID Token SSO is active; configure FIREBASE_SERVICE_ACCOUNT_JSON to enable server-minted Custom Tokens.',
        });
        return;
      }
      res.json({ customToken, uid: claims.sub, expiresIn: 3600 });
    } catch (err) {
      res.status(401).json({
        error: err instanceof Error ? err.message : 'Failed to issue custom token.',
      });
    }
  });

  app.post('/api/qr/create', (req, res) => {
    pruneExpiredQrSessions();
    if (qrSessions.size > 500) {
      res.status(429).json({ error: 'Too many active QR sessions. Try again shortly.' });
      return;
    }
    const deviceLabel =
      typeof req.body?.deviceLabel === 'string' && req.body.deviceLabel.trim()
        ? req.body.deviceLabel.trim().slice(0, 120)
        : 'Web Browser';
    const sessionId = crypto.randomUUID();
    const readSecret = crypto.randomBytes(24).toString('hex');
    const expiresAtMs = Date.now() + 5 * 60 * 1000;
    qrSessions.set(sessionId, {
      sessionId,
      readSecret,
      deviceLabel,
      status: 'pending',
      expiresAtMs,
    });
    res.json({ sessionId, readSecret, expiresAtMs });
  });

  app.post('/api/qr/approve', async (req, res) => {
    try {
      pruneExpiredQrSessions();
      const cfg = loadFirebaseConfig();
      if (!cfg) {
        res.status(503).json({ error: 'Firebase not configured on server.' });
        return;
      }
      const authHeader = req.headers.authorization || '';
      const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      if (!idToken) {
        res.status(401).json({ error: 'Sign in on this device before approving QR login.' });
        return;
      }
      const claims = await verifyFirebaseIdToken(idToken, cfg.projectId);
      const sessionId = typeof req.body?.sessionId === 'string' ? req.body.sessionId.trim() : '';
      const session = qrSessions.get(sessionId);
      if (!session || session.expiresAtMs < Date.now()) {
        res.status(404).json({ error: 'QR session expired or not found.' });
        return;
      }
      const customToken = mintFirebaseCustomToken(claims.sub, {
        qrApproved: true,
        domain: 'socializor.xyz',
      });
      session.status = 'approved';
      session.approvedByUid = claims.sub;
      session.approvedByEmail = claims.email || '';
      session.approvedByName = claims.name || '';
      session.customToken = customToken;
      session.requiresServiceAccountForCustomToken = !customToken;
      res.json({
        ok: true,
        approvedByUid: claims.sub,
        customTokenMinted: Boolean(customToken),
      });
    } catch (err) {
      res.status(401).json({
        error: err instanceof Error ? err.message : 'Unable to approve QR session.',
      });
    }
  });

  app.get('/api/qr/status/:sessionId', (req, res) => {
    pruneExpiredQrSessions();
    const sessionId = req.params.sessionId;
    const secret = req.headers['x-qr-secret'];
    const session = qrSessions.get(sessionId);
    if (!session) {
      res.status(404).json({ status: 'expired', error: 'QR session expired or invalid.' });
      return;
    }
    if (typeof secret !== 'string' || secret !== session.readSecret) {
      res.status(403).json({ error: 'Invalid QR session secret.' });
      return;
    }
    if (session.expiresAtMs < Date.now()) {
      qrSessions.delete(sessionId);
      res.json({ status: 'expired' });
      return;
    }
    const responsePayload = {
      status: session.status,
      expiresAtMs: session.expiresAtMs,
      approvedByUid: session.approvedByUid,
      approvedByEmail: session.approvedByEmail,
      approvedByName: session.approvedByName,
      customToken: session.customToken,
      requiresServiceAccountForCustomToken: session.requiresServiceAccountForCustomToken,
    };
    if (session.status === 'approved') {
      qrSessions.delete(sessionId);
    }
    res.json(responsePayload);
  });

  app.get('/api/dns/check', async (_req, res) => {
    const cfg = loadFirebaseConfig();
    const domain = 'socializor.xyz';
    const resolver = new dns.Resolver();
    resolver.setServers(['1.1.1.1', '8.8.8.8']);

    const safeResolve = async <T>(fn: () => Promise<T>): Promise<{ data: T | null; error: string | null }> => {
      try {
        return { data: await fn(), error: null };
      } catch (err) {
        const code = (err as NodeJS.ErrnoException)?.code || 'DNS_ERROR';
        return { data: null, error: code };
      }
    };

    const [mxRes, txtRes, dmarcRes, dkimRes, cnameRes] = await Promise.all([
      safeResolve(() => resolver.resolveMx(domain)),
      safeResolve(() => resolver.resolveTxt(domain)),
      safeResolve(() => resolver.resolveTxt(`_dmarc.${domain}`)),
      safeResolve(() => resolver.resolveTxt(`cf2024-1._domainkey.${domain}`)),
      safeResolve(() => resolver.resolveCname(`account.${domain}`)),
    ]);

    const txtFlat = (txtRes.data || []).map((chunks) => chunks.join(''));
    const dmarcFlat = (dmarcRes.data || []).map((chunks) => chunks.join(''));
    const dkimFlat = (dkimRes.data || []).map((chunks) => chunks.join(''));
    const mxHosts = (mxRes.data || []).map((r) => `${r.priority} ${r.exchange}`);

    const hasCloudflareMx = (mxRes.data || []).some((r) =>
      r.exchange.toLowerCase().endsWith('mx.cloudflare.net')
    );
    const hasSpf = txtFlat.some((t) => t.includes('v=spf1') && t.includes('_spf.mx.cloudflare.net'));
    const hasDmarc = dmarcFlat.some((t) => t.includes('v=DMARC1'));
    const hasDkim = dkimFlat.some((t) => t.includes('v=DKIM1'));
    const hasAccountCname = (cnameRes.data || []).length > 0;
    const hasFirebaseTxt = cfg?.projectId
      ? txtFlat.some((t) => t.includes('firebase=') || t.includes('google-site-verification='))
      : false;

    res.json({
      checkedAt: new Date().toISOString(),
      domain,
      records: {
        mx: {
          verified: hasCloudflareMx,
          found: mxHosts,
          error: mxRes.error,
        },
        spf: {
          verified: hasSpf,
          found: txtFlat.filter((t) => t.includes('v=spf1')),
          error: txtRes.error,
        },
        dkim: {
          verified: hasDkim,
          found: dkimFlat,
          error: dkimRes.error,
        },
        dmarc: {
          verified: hasDmarc,
          found: dmarcFlat,
          error: dmarcRes.error,
        },
        cname: {
          verified: hasAccountCname,
          found: cnameRes.data || [],
          error: cnameRes.error,
        },
        firebaseTxt: {
          verified: hasFirebaseTxt,
          found: txtFlat.filter((t) => t.includes('firebase=') || t.includes('google-site-verification=')),
          error: txtRes.error,
        },
      },
    });
  });

  // Dynamic mail provisioning: creates Cloudflare routing rule for {username}@socializor.xyz
  app.post('/api/mail/provision', async (req, res) => {
    try {
      const { uid, username } = req.body || {};
      if (!uid || !username) {
        return res.status(400).json({ ok: false, error: 'uid and username required' });
      }
      const local = String(username).trim().toLowerCase().replace(/[^a-z0-9._-]/g, '');
      if (local.length < 3) {
        return res.status(400).json({ ok: false, error: 'Invalid username' });
      }

      const token = process.env.CLOUDFLARE_API_TOKEN;
      const zone = process.env.CLOUDFLARE_ZONE_ID;
      if (!token || !zone) {
        console.error('provision: missing CLOUDFLARE_API_TOKEN or CLOUDFLARE_ZONE_ID');
        return res.status(500).json({ ok: false, error: 'Cloudflare credentials not configured on server' });
      }

      const email = `${local}@socializor.xyz`;
      const url = `https://api.cloudflare.com/client/v4/zones/${zone}/email/routing/rules`;
      console.log('provision: calling Cloudflare', { email, zone: zone.slice(0, 8) + '...' });

      const cfRes = await fetch(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          name: `auto-${local}`,
          enabled: true,
          matchers: [{ type: 'literal', field: 'to', value: email }],
          actions: [{ type: 'worker', value: ['socializor-email-router'] }],
        }),
      });

      const rawText = await cfRes.text();
      let data: any = {};
      try { data = JSON.parse(rawText); } catch { data = { raw: rawText.slice(0, 300) }; }

      console.log('provision: Cloudflare response', { status: cfRes.status, success: data.success, errors: data.errors });

      if (!cfRes.ok || !data.success) {
        const msg = data.errors?.[0]?.message || data.raw || `Cloudflare HTTP ${cfRes.status}`;
        return res.status(502).json({ ok: false, error: msg, cfStatus: cfRes.status, cfErrors: data.errors });
      }
      return res.json({ ok: true, email, ruleId: data.result?.id });
    } catch (err) {
      console.error('provision exception', err);
      return res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Provision failed' });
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
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Socializor Account server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Server failed to start:', err);
  process.exit(1);
});
