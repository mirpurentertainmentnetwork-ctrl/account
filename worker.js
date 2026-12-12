/**
 * Cloudflare Email Routing Worker for socializor.xyz
 *
 * Deploy to Cloudflare Workers and bind to a Catch-All Email Routing rule
 * for *@socializor.xyz in Cloudflare Dashboard -> Email -> Email Routing -> Routing Rules.
 *
 * Required Cloudflare Worker Secrets (wrangler secret put <NAME>):
 *   FIREBASE_PROJECT_ID   - Firebase project ID (e.g. gen-lang-client-0157438091)
 *   FIREBASE_DATABASE_ID  - Firestore database ID (e.g. ai-studio-...)
 *   FIREBASE_CLIENT_EMAIL - Service account client_email
 *   FIREBASE_PRIVATE_KEY  - Service account private_key (PEM format)
 */

function pemToArrayBuffer(pem) {
  const b64 = pem
    .replace(/-----BEGIN PRIVATE KEY-----/g, '')
    .replace(/-----END PRIVATE KEY-----/g, '')
    .replace(/\\n/g, '')
    .replace(/\s+/g, '');
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

function base64UrlEncodeBytes(bytes) {
  let binary = '';
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (let i = 0; i < arr.length; i++) {
    binary += String.fromCharCode(arr[i]);
  }
  return btoa(binary).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function base64UrlEncodeJson(obj) {
  return base64UrlEncodeBytes(new TextEncoder().encode(JSON.stringify(obj)));
}

async function getGoogleAccessToken(env) {
  const now = Math.floor(Date.now() / 1000);
  const header = base64UrlEncodeJson({ alg: 'RS256', typ: 'JWT' });
  const claimSet = base64UrlEncodeJson({
    iss: env.FIREBASE_CLIENT_EMAIL,
    scope: 'https://www.googleapis.com/auth/datastore',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
  });

  const unsignedJwt = `${header}.${claimSet}`;
  const keyData = pemToArrayBuffer(env.FIREBASE_PRIVATE_KEY);
  const cryptoKey = await crypto.subtle.importKey(
    'pkcs8',
    keyData,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );

  const signature = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    cryptoKey,
    new TextEncoder().encode(unsignedJwt)
  );
  const assertion = `${unsignedJwt}.${base64UrlEncodeBytes(signature)}`;

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });

  if (!tokenRes.ok) {
    throw new Error(`Google OAuth token exchange failed (${tokenRes.status})`);
  }

  const tokenData = await tokenRes.json();
  return tokenData.access_token;
}

async function lookupForwardTarget(domainEmail, env) {
  const accessToken = await getGoogleAccessToken(env);
  const dbId = env.FIREBASE_DATABASE_ID || '(default)';
  const endpoint = `https://firestore.googleapis.com/v1/projects/${env.FIREBASE_PROJECT_ID}/databases/${dbId}/documents:runQuery`;

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: 'users' }],
        where: {
          fieldFilter: {
            field: { fieldPath: 'domain_email' },
            op: 'EQUAL',
            value: { stringValue: domainEmail.toLowerCase().trim() },
          },
        },
        limit: 1,
      },
    }),
  });

  if (!res.ok) {
    throw new Error(`Firestore lookup failed (${res.status})`);
  }

  const rows = await res.json();
  const doc = rows?.[0]?.document;
  if (!doc || !doc.fields) return null;

  const originalGmail = doc.fields.original_gmail?.stringValue;
  const forwardingEnabled = doc.fields.emailForwardingEnabled?.booleanValue !== false;

  if (!originalGmail || !forwardingEnabled) {
    return null;
  }

  return originalGmail;
}

export default {
  async fetch(request, env) {
    const hasConfig = Boolean(
      env.FIREBASE_PROJECT_ID && env.FIREBASE_CLIENT_EMAIL && env.FIREBASE_PRIVATE_KEY
    );
    return new Response(
      JSON.stringify({
        ok: true,
        service: 'Socializor Email Routing Worker',
        domain: 'socializor.xyz',
        secretsConfigured: hasConfig,
        note: 'Email routing triggers on incoming mail to *@socializor.xyz via Email Routing rules.',
      }),
      {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }
    );
  },

  async email(message, env) {
    const rawTo = (message.to || '').trim();
    const angleMatch = rawTo.match(/<([^>]+)>/);
    const recipient = (angleMatch ? angleMatch[1] : rawTo).toLowerCase().trim();

    if (!recipient.endsWith('@socializor.xyz')) {
      message.setReject('Invalid destination domain.');
      return;
    }

    if (
      !env.FIREBASE_PROJECT_ID ||
      !env.FIREBASE_CLIENT_EMAIL ||
      !env.FIREBASE_PRIVATE_KEY
    ) {
      message.setReject('Email routing worker is missing Firebase credentials.');
      return;
    }

    try {
      const targetGmail = await lookupForwardTarget(recipient, env);
      if (!targetGmail) {
        message.setReject(`No active Socializor mailbox found for ${recipient}`);
        return;
      }

      // Note: Destination Gmail must be added & verified in Cloudflare Email Routing
      // Destinations list before Cloudflare permits message.forward().
      await message.forward(targetGmail);
    } catch (err) {
      message.setReject(`Temporary routing failure: ${err.message}`);
    }
  },
};
