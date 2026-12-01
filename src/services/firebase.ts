import { getApp, getApps, initializeApp } from 'firebase/app';
import {
  getAuth,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signInWithPopup,
  GoogleAuthProvider,
  signOut,
  type User,
} from 'firebase/auth';

// These values identify the Firebase web app. They are safe to ship in a client
// app; private service-account keys must never be placed here.
const firebaseConfig = {
  apiKey: 'AIzaSyBkbcpcFA64jSbkEjdZ8VzIjY1suIBjEzS8',
  authDomain: 'timecapsule-59ff1.firebaseapp.com',
  projectId: 'timecapsule-59ff1',
  storageBucket: 'timecapsule-59ff1.firebasestorage.app',
  messagingSenderId: '117813812100',
  appId: '1:117813812100:web:067a025e93b18e96c95bd1',
};

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const firebaseAuth = getAuth(app);

export async function createFirebaseAccount(email: string, password: string): Promise<User> {
  return (await createUserWithEmailAndPassword(firebaseAuth, email.trim(), password)).user;
}

export async function loginFirebaseAccount(email: string, password: string): Promise<User> {
  return (await signInWithEmailAndPassword(firebaseAuth, email.trim(), password)).user;
}

export async function loginWithGoogle(): Promise<User> {
  if (typeof window === 'undefined') {
    throw new Error('Google sign-in is available in the web build. Native Google sign-in requires an Expo development build and OAuth client IDs.');
  }
  const credential = await signInWithPopup(firebaseAuth, new GoogleAuthProvider());
  return credential.user;
}
