import 'dotenv/config';
import { firebaseAdminCredentialHint, firebaseAuth } from '../src/lib/server/auth/firebase.js';

const projectId = process.env.PUBLIC_FIREBASE_PROJECT_ID;

try {
  await firebaseAuth().listUsers(1);
  console.log('Firebase Admin credential check passed', {
    projectId,
    credentialSource: 'environment',
    authenticationApi: 'reachable'
  });
} catch (error) {
  const rawCode = typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;
  const code = typeof rawCode === 'string' && /^[a-zA-Z0-9_/-]{1,80}$/.test(rawCode) ? rawCode : 'unclassified';
  console.error('Firebase Admin credential check failed', {
    projectId: projectId ?? 'missing',
    code,
    hint: firebaseAdminCredentialHint(code) ?? 'Check Firebase Authentication availability, service-account access, and Hostinger outbound connectivity.'
  });
  process.exitCode = 1;
}