import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

export function firebaseAuth() {
  const name = 'site-auth';
  let app = getApps().find((app) => app.name === name);
  if (!app) {
    const projectId = process.env.PUBLIC_FIREBASE_PROJECT_ID;
    const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
    const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, '\n');
    if (!projectId || !clientEmail || !privateKey) throw new Error('Firebase Authentication is not configured.');
    app = initializeApp({ credential: cert({ projectId, clientEmail, privateKey }) }, name);
  }
  return getAuth(app);
}
