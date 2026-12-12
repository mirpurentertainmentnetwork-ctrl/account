import { auth } from './firebase';
import type { DecodedJwt, EcosystemPlatform } from '../types/account';

export const ECOSYSTEM_PLATFORMS: EcosystemPlatform[] = [
  {
    id: 'genzvid',
    name: 'GEN Z VID',
    domain: 'genzvid.socializor.xyz',
    url: 'https://genzvid.socializor.xyz',
    category: 'Video & Creator Hub',
    description: 'Short-form and long-form video streaming powered by your Socializor SSO identity.',
  },
  {
    id: 'daily',
    name: 'Daily',
    domain: 'daily.socializor.xyz',
    url: 'https://daily.socializor.xyz',
    category: 'News & Briefings',
    description: 'Real-time updates, curated briefings, and editorial digests synced across devices.',
  },
  {
    id: 'banglabook',
    name: 'Banglabook',
    domain: 'banglabook.socializor.xyz',
    url: 'https://banglabook.socializor.xyz',
    category: 'Social Community',
    description: 'Community network and discussions using your @socializor.xyz handle.',
  },
  {
    id: 'cloud',
    name: 'Cloud',
    domain: 'cloud.socializor.xyz',
    url: 'https://cloud.socializor.xyz',
    category: 'Storage & Drive',
    description: 'Encrypted file storage and workspace documents linked to your Socializor UID.',
  },
  {
    id: 'store',
    name: 'Store',
    domain: 'store.socializor.xyz',
    url: 'https://store.socializor.xyz',
    category: 'Marketplace',
    description: 'Digital goods, apps, and verified merchant checkout with Socializor Wallet.',
  },
  {
    id: 'pmbsiam',
    name: 'PMB SIAM Official',
    domain: 'pmbsiam.socializor.xyz',
    url: 'https://pmbsiam.socializor.xyz',
    category: 'Creator Portal',
    description: 'Official creator portal, announcements, and member access via Socializor SSO.',
  },
];

export async function getSSOToken(forceRefresh = false): Promise<string> {
  if (!auth) {
    throw new Error('Firebase not configured, please add config');
  }
  const user = auth.currentUser;
  if (!user) {
    throw new Error('No authenticated user session found. Please sign in first.');
  }
  return user.getIdToken(forceRefresh);
}

function base64UrlToUtf8(input: string): string {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (normalized.length % 4)) % 4;
  const padded = normalized + '='.repeat(padLen);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

export function decodeJwt(token: string): DecodedJwt | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const header = JSON.parse(base64UrlToUtf8(parts[0])) as Record<string, unknown>;
    const payload = JSON.parse(base64UrlToUtf8(parts[1])) as DecodedJwt['payload'];
    return { header, payload };
  } catch {
    return null;
  }
}

export async function requestCustomSSOToken(): Promise<{
  customToken?: string;
  uid?: string;
  expiresIn?: number;
  error?: string;
}> {
  const idToken = await getSSOToken(true);
  const res = await fetch('/api/sso/custom-token', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
    },
  });
  const data = (await res.json()) as {
    customToken?: string;
    uid?: string;
    expiresIn?: number;
    error?: string;
  };
  if (!res.ok) {
    return { error: data.error || `Server returned ${res.status}` };
  }
  return data;
}
