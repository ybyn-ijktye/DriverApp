import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, View } from 'react-native';

import { profileQuery } from '@/api/driver';
import { errorMessage } from '@/api/errors';
import { PhoneOtpFlow } from '@/components/phone-otp-flow';
import { AppText } from '@/components/ui/app-text';
import { Button } from '@/components/ui/button';
import { TextField } from '@/components/ui/text-field';
import { palette, radii, shadows, space } from '@/constants/tokens';
import { googleConfigured, useGoogleSignIn } from '@/data/google-auth';
import { deleteAccount, type DeleteProof } from '@/data/session';
import { phoneOtpAvailable } from '@/lib/phone-auth';
import type { Profile } from '@/store/slices/auth-slice';

const BODY = 'Your driver account and sign-in are deleted for good. Past deliveries are kept for our records. This cannot be undone.';

/** The password the server accepts at sign-up is at most this long. */
const PASSWORD_MAX = 128;

type Proof = 'password' | 'google' | 'phone' | 'none';

/**
 * How this account proves it's the owner: its password if it has one, else a fresh Google or text-message
 * sign-in (the server checks it is the same account and only minutes old).
 */
function proofFor(profile: Profile): Proof {
  if (profile.hasPassword ?? profile.provider === 'password') return 'password';
  if (profile.provider === 'google') return googleConfigured ? 'google' : 'none';
  if (profile.provider === 'phone' && profile.phoneNumber && phoneOtpAvailable) return 'phone';
  return 'none';
}

/**
 * Asks the driver to prove it's them, then deletes the account. On success the session ends and the root
 * layout swaps to sign-in, so there is nothing to close.
 */
export function DeleteAccountDialog({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  // Read fresh: the cached profile from sign-in doesn't say whether there is a password.
  const profile = useQuery({ ...profileQuery, enabled: visible, staleTime: 0 });
  const google = useGoogleSignIn();
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const proof = profile.data ? proofFor(profile.data) : null;

  function close() {
    if (busy) return;
    setPassword('');
    setError(null);
    onClose();
  }

  async function remove(with_: DeleteProof) {
    setBusy(true);
    setError(null);
    try {
      await deleteAccount(with_);
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : 'Could not delete your account. Try again.');
      setBusy(false);
    }
  }

  async function confirmWithGoogle() {
    setBusy(true);
    setError(null);
    try {
      const idToken = await google.getFirebaseIdToken();
      if (!idToken) throw new Error('Google sign-in was cancelled.');
      await remove({ idToken });
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : 'Could not confirm with Google. Try again.');
      setBusy(false);
    }
  }

  return (
    <Modal visible={visible} transparent animationType="fade" statusBarTranslucent onRequestClose={close}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.backdrop}>
        <ScrollView contentContainerStyle={styles.center} keyboardShouldPersistTaps="handled">
          <View style={styles.sheet} accessibilityViewIsModal>
            <AppText variant="cardTitle" accessibilityRole="header">
              Delete your account?
            </AppText>
            <AppText variant="body" color="textMuted">
              {BODY}
            </AppText>

            {profile.isPending ? (
              <ActivityIndicator color={palette.brand} />
            ) : profile.isError ? (
              <>
                <AppText variant="caption" color="danger" accessibilityRole="alert">
                  {errorMessage(profile.error, 'Could not load your account. Try again.')}
                </AppText>
                <Button label="Try again" variant="secondary" onPress={() => void profile.refetch()} />
              </>
            ) : proof === 'password' ? (
              <>
                <TextField
                  label="Password"
                  icon="lock"
                  value={password}
                  onChangeText={(text) => {
                    setPassword(text.slice(0, PASSWORD_MAX));
                    setError(null);
                  }}
                  secureTextEntry
                  autoComplete="current-password"
                  textContentType="password"
                  maxLength={PASSWORD_MAX}
                  hint="Enter your password to confirm it's you."
                  error={error}
                  onSubmitEditing={() => password && void remove({ password })}
                  editable={!busy}
                />
                <Button
                  label="Delete account"
                  variant="danger"
                  loading={busy}
                  disabled={password.length === 0}
                  onPress={() => void remove({ password })}
                />
              </>
            ) : proof === 'google' ? (
              <>
                <AppText variant="caption" color="textMuted">
                  You signed up with Google. Sign in with Google again to confirm it&apos;s you.
                </AppText>
                <Button
                  label="Confirm with Google and delete"
                  variant="danger"
                  loading={busy}
                  disabled={!google.ready}
                  onPress={() => void confirmWithGoogle()}
                />
              </>
            ) : proof === 'phone' && profile.data?.phoneNumber ? (
              <>
                <AppText variant="caption" color="textMuted">
                  We&apos;ll text a code to {profile.data.phoneNumber} to confirm it&apos;s you.
                </AppText>
                <PhoneOtpFlow
                  phone={profile.data.phoneNumber}
                  label="Send code"
                  verifyLabel="Verify and delete account"
                  fixedNumber
                  autoSubmit={false}
                  onToken={(idToken) => deleteAccount({ idToken })}
                />
              </>
            ) : (
              <AppText variant="caption" color="textMuted">
                This version of the app can&apos;t confirm your sign-in. Contact Local Mart support to delete your account.
              </AppText>
            )}

            {error && proof !== 'password' ? (
              <AppText variant="caption" color="danger" accessibilityRole="alert">
                {error}
              </AppText>
            ) : null}
            <Button label="Cancel" variant="ghost" disabled={busy} onPress={close} />
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: palette.scrim },
  center: { flexGrow: 1, justifyContent: 'center', padding: space.gutter },
  sheet: {
    gap: space.md,
    width: '100%',
    maxWidth: 420,
    alignSelf: 'center',
    padding: space.lg,
    borderRadius: radii.card,
    backgroundColor: palette.surface,
    boxShadow: shadows.card.boxShadow,
  },
});
