'use client';
import { signInAnonymously, type Auth } from 'firebase/auth';

export const ensureSignIn = async (auth: Auth) => {
  if (auth.currentUser) {
    return;
  }
  try {
    await signInAnonymously(auth);
  } catch (error) {
    console.error('Error signing in anonymously', error);
  }
};
