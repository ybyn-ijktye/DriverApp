import { useEffect, useEffectEvent, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { Button } from '@/components/ui/button';
import { TextField } from '@/components/ui/text-field';
import { space } from '@/constants/tokens';
import { useNow } from '@/hooks/use-now';
import { otpErrorMessage, phoneOtpAvailable, sendOtp, type OtpChallenge } from '@/lib/phone-auth';

/** How long after a code is sent before another can be asked for (Firebase also limits how often it texts). */
export const RESEND_AFTER_MS = 60_000;

/** 27 → "0:27". */
export const formatWait = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

/**
 * Text-message code sign-in for a number the caller already collected. Sends the code, asks for it, then
 * hands the Firebase ID token to `onToken`, which talks to the backend. Hidden when OTP is not set up.
 */
export function PhoneOtpFlow({
  phone,
  label,
  verifyLabel = 'Verify and continue',
  fixedNumber = false,
  autoSubmit = true,
  disabled = false,
  onToken,
}: {
  /** 10-digit number, already validated by the caller. Null keeps the button off. */
  phone: string | null;
  label: string;
  verifyLabel?: string;
  /** The code must go to this number (the account's own), so there is no "Use a different number". */
  fixedNumber?: boolean;
  /** Check a code read from the SMS straight away. Off where the button does something that can't be undone. */
  autoSubmit?: boolean;
  disabled?: boolean;
  onToken: (idToken: string) => Promise<void>;
}) {
  const [challenge, setChallenge] = useState<OtpChallenge | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentAt, setSentAt] = useState(0);
  const [resent, setResent] = useState(false);
  /** The code came from the SMS by itself (Android's SMS Retriever), not from the keyboard. */
  const [autoRead, setAutoRead] = useState(false);
  const now = useNow(1000);
  const resendIn = Math.max(0, Math.ceil((sentAt + RESEND_AFTER_MS - now) / 1000));

  // Android read the OTP SMS: fill the code in and check it, as if it had been typed.
  const fillReadCode = useEffectEvent((read: string) => {
    if (busy) return;
    setCode(read);
    setAutoRead(true);
    if (autoSubmit) void verify(read);
  });
  useEffect(() => challenge?.onCodeRead?.((read) => fillReadCode(read)), [challenge]);

  if (!phoneOtpAvailable) return null;

  async function send() {
    if (!phone) return;
    const resending = challenge !== null;
    setBusy(true);
    setError(null);
    setResent(false);
    setAutoRead(false);
    try {
      setChallenge(await sendOtp(phone));
      setCode('');
      setSentAt(Date.now());
      setResent(resending);
    } catch (e) {
      setError(otpErrorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function verify(entered: string = code) {
    if (!challenge) return;
    setBusy(true);
    setError(null);
    try {
      await onToken(await challenge.confirm(entered));
      // The root layout swaps screens once the session changes, so there is nothing to reset on success.
    } catch (e) {
      const firebase = typeof e === 'object' && e !== null && 'code' in e && String((e as { code: unknown }).code).startsWith('auth/');
      setError(firebase ? otpErrorMessage(e) : e instanceof Error ? e.message : 'Something went wrong. Try again.');
      setBusy(false);
    }
  }

  return (
    <View style={styles.wrap}>
      {challenge ? (
        <>
          <AppText variant="cardTitle" accessibilityRole="header">
            SMS verification
          </AppText>
          <AppText variant="caption" color="textMuted">
            {autoRead
              ? autoSubmit
                ? `OTP read from the SMS to ${phone}. Checking it…`
                : `OTP read from the SMS to ${phone}.`
              : resent
                ? `We sent a new OTP to ${phone}. Use the latest one.`
                : `Enter the 6-digit OTP sent to ${phone}. On Android it fills in by itself when the SMS arrives.`}
          </AppText>
          <TextField
            label="One-time password (OTP)"
            value={code}
            onChangeText={(text) => {
              setCode(text.replace(/\D/g, '').slice(0, 6));
              setAutoRead(false);
            }}
            keyboardType="number-pad"
            autoComplete="sms-otp"
            textContentType="oneTimeCode"
            maxLength={6}
          />
          <Button label={verifyLabel} loading={busy} disabled={disabled || code.trim().length !== 6} onPress={() => void verify()} />
          <Button
            label={resendIn > 0 ? `Resend OTP in ${formatWait(resendIn)}` : 'Resend OTP'}
            variant="ghost"
            disabled={busy || resendIn > 0}
            onPress={() => void send()}
          />
          {fixedNumber ? null : (
            <Button label="Use a different number" variant="secondary" disabled={busy} onPress={() => { setChallenge(null); setError(null); setResent(false); }} />
          )}
        </>
      ) : (
        <Button label={label} variant="secondary" loading={busy} disabled={disabled || phone === null} onPress={() => void send()} />
      )}
      {error ? (
        <AppText variant="caption" color="danger" accessibilityRole="alert">
          {error}
        </AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: space.sm },
});
