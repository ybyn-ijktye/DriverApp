/**
 * Phone OTP: Firebase texts a code, the person types it, and we hand the resulting Firebase ID token to
 * the backend (`signInWithPhone` in `data/session.ts`), which verifies it. The token is the only thing the backend trusts.
 *
 * Native uses `@react-native-firebase/auth`, which runs in a development build, not Expo Go, and reads the
 * per-platform config files named in `app.json`. The web build uses the Firebase JS SDK (`phone-auth.web.ts`).
 */
import { startAppCheck } from './app-check';
import { toE164, type OtpChallenge } from './phone-auth-shared';

export { otpErrorMessage, toE164, type OtpChallenge } from './phone-auth-shared';

export const phoneOtpAvailable = true;

/**
 * Firebase's fictional test numbers (comma-separated, e.g. +919394456602). A sideloaded build can't pass Play
 * Integrity, so Firebase would open a reCAPTCHA web page even for these. For them only, skip the app check:
 * Firebase accepts it for test numbers and refuses it for every real number.
 */
const testNumbers = (process.env.EXPO_PUBLIC_OTP_TEST_NUMBERS ?? '').split(',').map((n) => n.trim()).filter(Boolean);


/** Instant verification proves the number without a code, but sign-in here always needs the typed OTP. */
const noSmsMessage = 'No OTP was sent because this phone confirmed the number by itself. Wait a minute and try again.';

export async function sendOtp(phone: string): Promise<OtpChallenge> {
  // Loaded lazily so a build without the native module (Expo Go) can still open the app.
  let auth: typeof import('@react-native-firebase/auth');
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    auth = require('@react-native-firebase/auth');
  } catch {
    throw new Error('Phone sign-in needs the development build of this app. It does not run in Expo Go.');
  }
  startAppCheck();
  const e164 = toE164(phone);
  const firebaseAuth = auth.getAuth();
  firebaseAuth.settings.appVerificationDisabledForTesting = testNumbers.includes(e164);
  // Not `signInWithPhoneNumber`: on Android it signs the number in by itself whenever Play services verifies
  // it (instantly with no SMS, or by reading the SMS), creating the Firebase user before anyone types a code.
  // `verifyPhoneNumber` only reports what happened; nobody is signed in until the code checks out.
  /** The code Android read from the SMS, kept for a screen that subscribes after it arrived. */
  let readCode: string | null = null;
  const readers = new Set<(code: string) => void>();
  const verificationId = await new Promise<string>((resolve, reject) => {
    let sent = false;
    auth.verifyPhoneNumber(firebaseAuth, e164).on(
      'state_changed',
      (snapshot) => {
        if (snapshot.state === auth.PhoneAuthState.CODE_SENT && snapshot.verificationId) {
          sent = true;
          resolve(snapshot.verificationId);
        } else if (snapshot.state === auth.PhoneAuthState.AUTO_VERIFIED) {
          // After the SMS went out: Play services read it (SMS Retriever). The code goes to the screen, which
          // checks it through `confirm` exactly as if it had been typed.
          if (sent && snapshot.code) {
            readCode = snapshot.code;
            readers.forEach((listener) => listener(snapshot.code as string));
          }
          // Before any code went out: Android's instant verification, which sends no SMS at all.
          else if (!sent) reject(new Error(noSmsMessage));
        }
      },
      reject,
    );
  });
  return {
    async confirm(code) {
      const credential = auth.PhoneAuthProvider.credential(verificationId, code.trim());
      const { user } = await auth.signInWithCredential(firebaseAuth, credential);
      return user.getIdToken();
    },
    onCodeRead(listener) {
      if (readCode) listener(readCode);
      readers.add(listener);
      return () => void readers.delete(listener);
    },
  };
}
