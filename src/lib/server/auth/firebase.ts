import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

export function firebaseAuth() {
  const name = 'site-auth';
  let app = getApps().find((app) => app.name === name);
  if (!app) {
    const projectId = process.env.PUBLIC_FIREBASE_PROJECT_ID;
    const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
    const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, '\n');
    if (!projectId || !clientEmail || !privateKey) {
      const missing = [!projectId && 'PUBLIC_FIREBASE_PROJECT_ID', !clientEmail && 'FIREBASE_CLIENT_EMAIL', !privateKey && 'FIREBASE_PRIVATE_KEY'].filter(Boolean);
      console.error('Firebase Admin configuration missing', { variables: missing });
      throw Object.assign(new Error('Firebase Authentication is not configured.'), { code: 'auth/configuration-missing' });
    }
    app = initializeApp({ credential: cert({ projectId, clientEmail, privateKey }) }, name);
  }
  return getAuth(app);
}
