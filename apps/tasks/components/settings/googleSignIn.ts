import { GoogleSignin } from "@react-native-google-signin/google-signin";

export const canConnectGoogleHere = true;

export async function requestGoogleServerAuthCode(webClientId: string): Promise<string | null | undefined> {
  GoogleSignin.configure({
    webClientId,
    offlineAccess: true,
    forceCodeForRefreshToken: true,
    scopes: ["email", "https://www.googleapis.com/auth/calendar"],
  });
  await GoogleSignin.hasPlayServices();
  const result = await GoogleSignin.signIn();
  if (result.type !== "success") return undefined;
  return result.data.serverAuthCode ?? null;
}

export async function signOutGoogle(): Promise<void> {
  await GoogleSignin.signOut().catch(() => null);
}
