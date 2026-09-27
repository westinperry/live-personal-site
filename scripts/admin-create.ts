import { connection } from './_env.js';
import { prompt } from './_prompt.js';
import { firebaseAuth } from '../src/lib/server/auth/firebase.js';

const uid = await prompt('Firebase user UID to grant admin access: ');
const user = await firebaseAuth().getUser(uid);
if (user.disabled || !user.email) throw new Error('Choose an enabled Firebase user with an email address.');
const email = user.email.toLowerCase();
const db = await connection();
try {
  const [existing] = await db.execute('SELECT id FROM users WHERE firebase_uid=?', [uid]);
  const account = (existing as { id: number }[])[0];
  if (account) await db.execute('UPDATE users SET email=?,is_admin=TRUE WHERE id=?', [email, account.id]);
  else await db.execute('INSERT INTO users(email,firebase_uid,is_admin) VALUES(?,?,TRUE)', [email, uid]);
  console.log(`Admin linked: ${email}`);
} finally { await db.end(); }
