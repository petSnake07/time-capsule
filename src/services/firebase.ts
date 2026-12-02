import { getApp, getApps, initializeApp } from 'firebase/app';
import {
  getAuth,
  reload,
  sendEmailVerification,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signInWithPopup,
  GoogleAuthProvider,
  signOut,
  deleteUser,
  type User,
} from 'firebase/auth';

// These values identify the Firebase web app. They are safe to ship in a client
// app; private service-account keys must never be placed here.
const firebaseConfig = {
  apiKey: 'AIzaSyBkbcpFA64jSbkEjdZ8VzIjY1suIBjEzS8',
  authDomain: 'timecapsule-59ff1.firebaseapp.com',
  projectId: 'timecapsule-59ff1',
  storageBucket: 'timecapsule-59ff1.firebasestorage.app',
  messagingSenderId: '117813812100',
  appId: '1:117813812100:web:067a025e93b18e96c95bd1',
};

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const firebaseAuth = getAuth(app);

export async function createFirebaseAccount(email: string, password: string): Promise<User> {
  try {
    const user = (await createUserWithEmailAndPassword(firebaseAuth, email.trim(), password)).user;
    await sendEmailVerification(user);
    return user;
  } catch (error) {
    // Allow a user who began signup but never verified to request a new email.
    if (error && typeof error === 'object' && 'code' in error && error.code === 'auth/email-already-in-use') {
      const user = (await signInWithEmailAndPassword(firebaseAuth, email.trim(), password)).user;
      await reload(user);
      if (!user.emailVerified) {
        await sendEmailVerification(user);
        return user;
      }
    }
    throw error;
  }
}

export async function isFirebaseEmailVerified(): Promise<boolean> {
  const user = firebaseAuth.currentUser;
  if (!user) return false;
  await reload(user);
  return firebaseAuth.currentUser?.emailVerified === true;
}

export async function resendFirebaseVerification(): Promise<void> {
  const user = firebaseAuth.currentUser;
  if (!user) throw new Error('Start account creation before requesting a verification email.');
  await sendEmailVerification(user);
}

export async function loginFirebaseAccount(email: string, password: string): Promise<User> {
  const user = (await signInWithEmailAndPassword(firebaseAuth, email.trim(), password)).user;
  await reload(user);
  if (!firebaseAuth.currentUser?.emailVerified) {
    await signOut(firebaseAuth);
    throw new Error('Please verify your email before logging in. Check your inbox or spam folder.');
  }
  return user;
}

export async function loginWithGoogle(): Promise<User> {
  if (typeof window === 'undefined') {
    throw new Error('Google sign-in is available in the web build. Native Google sign-in requires an Expo development build and OAuth client IDs.');
  }
  const credential = await signInWithPopup(firebaseAuth, new GoogleAuthProvider());
  return credential.user;
}

export async function logoutFirebaseAccount(): Promise<void> {
  if (firebaseAuth.currentUser) await signOut(firebaseAuth);
}

export async function deleteFirebaseAccount(): Promise<void> {
  const user = firebaseAuth.currentUser;
  if (user) await deleteUser(user);
}
