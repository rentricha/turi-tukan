import { getApps, initializeApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  getAuth,
  GoogleAuthProvider,
  signInWithEmailAndPassword,
  signOut as firebaseSignOut,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { usernameToEmail } from './validation';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export const BOOTSTRAPPED_ADMIN_EMAIL = 'rentricha@gmail.com';

export async function signInWithUsernamePassword(username: string, password: string) {
  const cleanUser = username
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\u00A0/g, ' ')
    .trim()
    .replace(/^'+/, '')
    .trim()
    .toLowerCase();
  const cleanPass = password
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\u00A0/g, ' ')
    .trim();
  const email = usernameToEmail(cleanUser);
  return signInWithEmailAndPassword(auth, email, cleanPass);
}

export type ProvisionAuthResult =
  | { status: 'created'; email: string }
  | { status: 'already_exists'; email: string }
  | { status: 'disabled'; email: string; message: string }
  | { status: 'error'; code?: string; email: string; message: string };

/**
 * Provisions a Firebase Email/Password account using a secondary Firebase app instance
 * so the currently signed-in Admin session is never interrupted.
 */
export async function provisionPasswordAccount(
  username: string,
  password: string
): Promise<ProvisionAuthResult> {
  const email = usernameToEmail(username);
  const secondaryApp =
    getApps().find((a) => a.name === 'secondary') || initializeApp(firebaseConfig, 'secondary');
  const secondaryAuth = getAuth(secondaryApp);

  try {
    await createUserWithEmailAndPassword(secondaryAuth, email, password);
    await firebaseSignOut(secondaryAuth);
    return { status: 'created', email };
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code || '';
    const message = err instanceof Error ? err.message : String(err);
    await firebaseSignOut(secondaryAuth).catch(() => {});

    if (code === 'auth/email-already-in-use') {
      return { status: 'already_exists', email };
    }
    if (code === 'auth/operation-not-allowed') {
      return {
        status: 'disabled',
        email,
        message:
          'Metode login Email/Password belum diaktifkan di Firebase Console. Aktifkan di Authentication → Sign-in method → Email/Password.',
      };
    }
    return {
      status: 'error',
      code,
      email,
      message:
        code === 'auth/weak-password'
          ? 'Password minimal 6 karakter.'
          : code === 'auth/invalid-email'
          ? 'Format username/email login tidak valid.'
          : code === 'auth/too-many-requests'
          ? 'Terlalu banyak permintaan dalam waktu singkat. Tunggu beberapa saat lalu ulangi.'
          : message || 'Gagal mengaktifkan akun login.',
    };
  }
}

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

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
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

export async function testConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
      return false;
    }
    return true;
  }
}
