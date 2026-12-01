import {
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult
} from "firebase/auth";
import { auth } from "@/lib/firebase";

const mapFirebaseUser = (user) => ({
  email: user.email,
  displayName: user.displayName || user.email?.split('@')[0] || 'User',
  phoneNumber: user.phoneNumber || '',
  uid: user.uid,
  photoURL: user.photoURL || ''
});

/**
 * Consume pending Google redirect sign-in result (when popup was blocked and redirected).
 */
export const consumeGoogleRedirectResult = async () => {
  try {
    const result = await getRedirectResult(auth);
    if (result?.user) {
      return mapFirebaseUser(result.user);
    }
  } catch (error) {
    console.error("Firebase Google Redirect result error:", error);
  }
  return null;
};

/**
 * Dispatches 1-Click Google Sign-In via Firebase with automatic redirect fallback if popup is blocked.
 */
export const signInWithGoogle = async (redirectContext = 'customer') => {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });

  try {
    const result = await signInWithPopup(auth, provider);
    return mapFirebaseUser(result.user);
  } catch (error) {
    console.error("Firebase Google Sign-In error:", error);

    if (
      error.code === 'auth/popup-blocked' ||
      error.code === 'auth/operation-not-supported-in-this-environment'
    ) {
      if (typeof window !== 'undefined') {
        try {
          sessionStorage.setItem('ak_google_redirect_context', redirectContext);
        } catch (e) {}
      }
      await signInWithRedirect(auth, provider);
      return { redirected: true };
    }

    let friendlyMessage = error.message;
    if (error.code === 'auth/popup-closed-by-user' || error.code === 'auth/cancelled-popup-request') {
      friendlyMessage = 'Google Sign-In popup was closed before completion. Please try again.';
    } else if (error.code === 'auth/unauthorized-domain') {
      const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
      friendlyMessage = `Domain "${host}" is not authorized in Firebase Console (Authentication -> Settings -> Authorized domains).`;
    } else if (error.code === 'auth/operation-not-allowed') {
      friendlyMessage = 'Google Sign-In provider is not enabled in Firebase Console (Authentication -> Sign-in method).';
    } else if (error.code === 'auth/network-request-failed') {
      friendlyMessage = 'Network error while connecting to Google. Please check your internet connection.';
    }
    const err = new Error(friendlyMessage);
    err.code = error.code;
    throw err;
  }
};
