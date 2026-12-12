import { activeFirebaseProjectId } from './firebase';

export const SOCIALIZOR_DOMAIN = 'socializor.xyz';
export const ACCOUNT_HOSTNAME = 'account.socializor.xyz';

export function generateDomainEmail(originalEmail: string): string {
  const trimmed = originalEmail.trim().toLowerCase();
  const atIdx = trimmed.indexOf('@');
  const rawLocal = atIdx > 0 ? trimmed.slice(0, atIdx) : trimmed;
  const sanitized = rawLocal
    .replace(/[^a-z0-9._-]/g, '.')
    .replace(/\.{2,}/g, '.')
    .replace(/^[._-]+|[._-]+$/g, '');
  const localPart = sanitized || 'member';
  return `${localPart}@${SOCIALIZOR_DOMAIN}`;
}

export function resolveLoginEmail(input: string): {
  firebaseEmail: string;
  usedDomainMapping: boolean;
} {
  const normalized = input.trim().toLowerCase();
  if (normalized.endsWith(`@${SOCIALIZOR_DOMAIN}`)) {
    const localPart = normalized.slice(0, normalized.indexOf('@'));
    return {
      firebaseEmail: `${localPart}@gmail.com`,
      usedDomainMapping: true,
    };
  }
  return {
    firebaseEmail: normalized,
    usedDomainMapping: false,
  };
}

export async function sha256Hex(value: string): Promise<string> {
  const data = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function isSafeHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export interface DnsRecordSpec {
  id: 'mx' | 'spf' | 'dkim' | 'dmarc' | 'cname' | 'firebaseTxt';
  type: 'MX' | 'TXT' | 'CNAME';
  name: string;
  value: string;
  priority?: string;
  ttl: string;
  purpose: string;
}

export function getRequiredDnsRecords(): DnsRecordSpec[] {
  const projectHint = activeFirebaseProjectId || 'your-firebase-project-id';
  return [
    {
      id: 'mx',
      type: 'MX',
      name: '@ (socializor.xyz)',
      priority: '69 / 34 / 10',
      value: 'route1.mx.cloudflare.net, route2.mx.cloudflare.net, route3.mx.cloudflare.net',
      ttl: 'Auto',
      purpose: 'Routes incoming @socializor.xyz emails to Cloudflare Email Routing Workers.',
    },
    {
      id: 'spf',
      type: 'TXT',
      name: '@ (socializor.xyz)',
      value: 'v=spf1 include:_spf.mx.cloudflare.net ~all',
      ttl: 'Auto',
      purpose: 'Authorizes Cloudflare Email Routing servers to forward mail for socializor.xyz.',
    },
    {
      id: 'dkim',
      type: 'TXT',
      name: 'cf2024-1._domainkey',
      value: 'v=DKIM1; h=sha256; k=rsa; p=<COPY_YOUR_CLOUDFLARE_DKIM_KEY_FROM_DASHBOARD>',
      ttl: 'Auto',
      purpose: 'Cryptographic DKIM signing key generated in Cloudflare Email Routing settings.',
    },
    {
      id: 'dmarc',
      type: 'TXT',
      name: '_dmarc',
      value: 'v=DMARC1; p=quarantine; rua=mailto:dmarc@socializor.xyz; adkim=s; aspf=s',
      ttl: 'Auto',
      purpose: 'Enforces SPF/DKIM alignment and protects @socializor.xyz against spoofing.',
    },
    {
      id: 'cname',
      type: 'CNAME',
      name: 'account',
      value: `${projectHint}.web.app`,
      ttl: 'Auto (Proxied)',
      purpose: 'Points account.socializor.xyz to your hosted SSO portal.',
    },
    {
      id: 'firebaseTxt',
      type: 'TXT',
      name: '@ (socializor.xyz)',
      value: `firebase=${projectHint}`,
      ttl: 'Auto',
      purpose: 'Verifies domain ownership in Firebase Hosting & Authentication custom domains.',
    },
  ];
}
