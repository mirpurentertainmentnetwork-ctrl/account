import type { Timestamp } from 'firebase/firestore';

export interface UserProfile {
  uid: string;
  firstName: string;
  lastName: string;
  displayName: string;
  original_gmail: string;
  domain_email: string;
  birthday?: string;
  gender?: string;
  phoneNumber?: string;
  photoURL?: string;
  emailForwardingEnabled: boolean;
  recoveryEmail?: string;
  preferredCurrency?: string;
  twoFactorPhoneEnabled?: boolean;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface PasskeyCredentialRecord {
  id: string;
  uid: string;
  credentialId: string;
  publicKeySpki: string;
  algorithm: number;
  deviceName: string;
  createdAt?: Timestamp | null;
}

export interface BluetoothDeviceRecord {
  id: string;
  uid: string;
  deviceId: string;
  name: string;
  gattConnected: boolean;
  pairedAt?: Timestamp | null;
}

export interface LinkedAppRecord {
  id: string;
  uid: string;
  appId: string;
  appName: string;
  appUrl: string;
  lastAuthorizedAt?: Timestamp | null;
  createdAt?: Timestamp | null;
}

export interface SharedContactRecord {
  id: string;
  uid: string;
  name: string;
  email: string;
  relationship: string;
  createdAt?: Timestamp | null;
}

export interface EcosystemPlatform {
  id: string;
  name: string;
  domain: string;
  url: string;
  category: string;
  description: string;
}

export interface DecodedJwt {
  header: Record<string, unknown>;
  payload: {
    iss?: string;
    aud?: string;
    auth_time?: number;
    user_id?: string;
    sub?: string;
    iat?: number;
    exp?: number;
    email?: string;
    email_verified?: boolean;
    phone_number?: string;
    name?: string;
    picture?: string;
    firebase?: {
      sign_in_provider?: string;
      identities?: Record<string, string[]>;
    };
    [key: string]: unknown;
  };
}

export interface DnsRecordCheckItem {
  verified: boolean;
  found: string[];
  error: string | null;
}

export interface DnsCheckResponse {
  checkedAt: string;
  domain: string;
  records: {
    mx: DnsRecordCheckItem;
    spf: DnsRecordCheckItem;
    dkim: DnsRecordCheckItem;
    dmarc: DnsRecordCheckItem;
    cname: DnsRecordCheckItem;
    firebaseTxt: DnsRecordCheckItem;
  };
}

export type AccountSection =
  | 'home'
  | 'personal'
  | 'security'
  | 'privacy'
  | 'wallet'
  | 'apps'
  | 'people'
  | 'dns';
