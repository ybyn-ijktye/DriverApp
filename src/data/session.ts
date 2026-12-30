import { File as DeviceFile } from 'expo-file-system';
import { Platform } from 'react-native';

import { apiRequest, type Envelope } from '@/api/client';
import { safely } from '@/api/errors';
import { unregisterDevice } from '@/lib/push';
import {
  googleLoginMutation,
  loginMutation,
  phoneLoginMutation,
  profileQuery,
  registerMutation,
  submitDocumentsMutation,
  uploadDocumentMutation,
} from '@/api/driver';
import { runMutation } from '@/api/mutate';
import { queryClient } from '@/api/query-client';
import { useAppSelector } from '@/store/hooks';
import { profileLoaded, restoreFailed, signedIn, signedOut, type Profile } from '@/store/slices/auth-slice';
import { store } from '@/store/store';

/** What screens read about the signed-in driver. The token and profile live in the Redux `auth` slice. */
export type Session = {
  /** `loading` until the stored token has been checked against the server. */
  status: 'loading' | 'signedOut' | 'signedIn';
  name?: string;
  email?: string;
  /** pending-documents | under-review | approved | rejected | suspended */
  profileStatus?: string;
  /** Only an approved, active profile may trade; every other state is "on hold". */
  canOperate: boolean;
  reviewNote?: string;
};

export function useSession(): Session {
  const status = useAppSelector((s) => s.auth.status);
  const profile = useAppSelector((s) => s.auth.profile);
  return {
    status,
    name: profile?.name,
    email: profile?.email,
    profileStatus: profile?.profileStatus,
    canOperate: profile?.canOperate ?? false,
    reviewNote: profile?.reviewNote,
  };
}

const { dispatch } = store;

export const signOut = async () => {
  // First, while still signed in: stop this driver's alerts reaching this phone.
  await unregisterDevice();
  dispatch(signedOut());
};

/** What proves the driver is at the phone: the password, or a Firebase ID token from a Google or OTP sign-in just now. */
export type DeleteProof = { password: string } | { idToken: string };

/**
 * Deletes this driver's account on the server, then signs out. The server refuses (403) a wrong password or a
 * stale sign-in, and (409) while an order or delivery is still in progress, and the message says so. The
 * server already removed this phone's push token.
 */
export async function deleteAccount(proof: DeleteProof) {
  await safely(apiRequest<Envelope<null>>('/drivers/me', { method: 'DELETE', body: proof }));
  queryClient.clear();
  dispatch(signedOut());
}

/** On launch: if a token was restored from secure storage, confirm it with the server; otherwise show sign-in. */
export async function restoreSession() {
  if (!store.getState().auth.token) return void dispatch(signedOut());
  try {
    const profile = await queryClient.fetchQuery({ ...profileQuery, staleTime: 0 });
    dispatch(profileLoaded(profile));
  } catch {
    // An expired or revoked token already signed out through the auth guard. For a plain network
    // failure, stay signed out rather than showing a half-loaded app (the token is kept for next launch).
    if (store.getState().auth.status === 'loading') dispatch(restoreFailed());
  }
}

/** Re-reads the profile: how a held driver finds out they have been approved. */
export async function refreshProfile() {
  const profile = await safely(queryClient.fetchQuery({ ...profileQuery, staleTime: 0 }));
  dispatch(profileLoaded(profile));
}

function startSession({ token, ...profile }: Profile & { token: string }) {
  dispatch(signedIn({ token, profile }));
}

export async function signIn(email: string, password: string) {
  startSession(await safely(runMutation(loginMutation, { email, password })));
}

/** With `phoneIdToken` (from a text-message code for `phoneNumber`) the account's number is verified. */
export async function register(input: { name: string; email: string; password: string; phoneNumber: string; phoneIdToken?: string }) {
  startSession(await safely(runMutation(registerMutation, input)));
}

/** `idToken` is a Firebase ID token from Google sign-in. `phoneNumber` is kept when this creates the account. */
export async function signInWithGoogle(idToken: string, phoneNumber?: string) {
  startSession(await safely(runMutation(googleLoginMutation, { idToken, phoneNumber })));
}

/** `idToken` is a Firebase phone-OTP ID token. `name` is used only when this creates the account. */
export async function signInWithPhone(idToken: string, name?: string) {
  startSession(await safely(runMutation(phoneLoginMutation, { idToken, name })));
}

export type PickedFile = { uri: string; name: string; mimeType: string; file?: File };

/** Hosts one file and returns its URL. */
export async function uploadDocument(picked: PickedFile) {
  const form = new FormData();
  if (Platform.OS === 'web') {
    form.append('file', picked.file ?? (await (await fetch(picked.uri)).blob()), picked.name);
  } else {
    // Expo's fetch can't send React Native's { uri, name, type } parts; it reads a file-system File instead.
    // The picker's cached copy keeps the extension, so the File's name and type match what was picked.
    form.append('file', new DeviceFile(picked.uri));
  }
  return (await safely(runMutation(uploadDocumentMutation, form))).url;
}

/** Sends the hosted URLs for review, then follows the new status. */
export async function submitDocuments(documents: { kind: string; url: string }[]) {
  dispatch(profileLoaded(await safely(runMutation(submitDocumentsMutation, documents))));
}
