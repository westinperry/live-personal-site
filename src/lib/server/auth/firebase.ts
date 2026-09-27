import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { createPrivateKey } from 'node:crypto';

function configurationError(code: string, message: string): never {
  console.error('Firebase Admin configuration check failed', { code });
  throw Object.assign(new Error(message), { code });
}

export function firebaseAdminCredentialHint(code: unknown) {
  switch (code) {
    case 'auth/configuration-missing': return 'Set PUBLIC_FIREBASE_PROJECT_ID on the server.';
    case 'auth/service-account-fields-invalid': return 'Set both FIREBASE_CLIENT_EMAIL and FIREBASE_PRIVATE_KEY as server-side environment variables.';
    case 'auth/private-key-invalid': return 'Check the FIREBASE_PRIVATE_KEY formatting or replace the service-account key.';
    case 'auth/admin-credential-initialization-failed': return 'Firebase Admin could not initialize this service-account credential.';
    case 'app/invalid-credential': return 'Firebase rejected the Admin credential. Confirm the key is active and belongs to this project.';
    case 'auth/insufficient-permission': return 'The service account lacks permission to access Firebase Authentication.';
    case 'auth/network-request-failed': return 'Check Hostinger outbound connectivity to Google APIs.';
    default: return undefined;
  }
}

export function firebaseAuth() {
  const name = 'site-auth';
  let app = getApps().find((app) => app.name === name);
  if (!app) {
    const projectId = process.env.PUBLIC_FIREBASE_PROJECT_ID;
    if (!projectId) configurationError('auth/configuration-missing', 'Firebase Authentication is not configured.');

    const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
    const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, '\n');
    if (!clientEmail || !privateKey) {
      configurationError('auth/service-account-fields-invalid', 'Firebase Authentication service-account environment variables are missing.');
    }
    try {
      createPrivateKey(privateKey);
    } catch {
      configurationError('auth/private-key-invalid', 'Firebase Authentication private key is invalid.');
    }

    try {
      app = initializeApp({
        credential: cert({
          projectId,
          clientEmail,
          privateKey
        })
      }, name);
    } catch {
      configurationError('auth/admin-credential-initialization-failed', 'Firebase Admin could not initialize its credentials.');
    }
  }
  return getAuth(app);
}
