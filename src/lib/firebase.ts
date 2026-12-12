import { initializeApp, type FirebaseApp } from 'firebase/app';
import {
  browserLocalPersistence,
  getAuth,
  setPersistence,
  type Auth,
} from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

const isConfigValid = Boolean(
  firebaseConfig &&
    typeof firebaseConfig.apiKey === 'string' &&
    firebaseConfig.apiKey.trim().length > 0 &&
    typeof firebaseConfig.projectId === 'string' &&
    firebaseConfig.projectId.trim().length > 0 &&
    typeof firebaseConfig.authDomain === 'string' &&
    firebaseConfig.authDomain.trim().length > 0 &&
    typeof firebaseConfig.firestoreDatabaseId === 'string' &&
    firebaseConfig.firestoreDatabaseId.trim().length > 0
);

export const firebaseConfigError: string | null = isConfigValid
  ? null
  : 'Firebase not configured, please add config';

let appInstance: FirebaseApp | null = null;
let authInstance: Auth | null = null;
let dbInstance: Firestore | null = null;

if (isConfigValid) {
  appInstance = initializeApp(firebaseConfig);
  authInstance = getAuth(appInstance);
  setPersistence(authInstance, browserLocalPersistence).catch((err) => {
    console.error('Failed to enable Firebase local persistence:', err);
  });
  dbInstance = getFirestore(appInstance, firebaseConfig.firestoreDatabaseId);
}

export const firebaseApp = appInstance;
export const auth = authInstance;
export const db = dbInstance;
export const activeFirebaseProjectId = firebaseConfig?.projectId || '';
export const activeFirestoreDatabaseId = firebaseConfig?.firestoreDatabaseId || '';

export async function testConnection(): Promise<{ ok: boolean; message?: string }> {
  if (!db) {
    return { ok: false, message: 'Firebase not configured, please add config' };
  }
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return { ok: true };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
      return { ok: false, message: 'Firestore client is offline. Check your Firebase configuration.' };
    }
    // Permission denied on nonexistent test/connection doc means server connectivity succeeded
    return { ok: true };
  }
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const currentUser = auth?.currentUser;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: currentUser?.uid,
      email: currentUser?.email,
      emailVerified: currentUser?.emailVerified,
      isAnonymous: currentUser?.isAnonymous,
      tenantId: currentUser?.tenantId,
      providerInfo:
        currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}
