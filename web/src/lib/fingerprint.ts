import { browserSupportsWebAuthn, startAuthentication, startRegistration, type PublicKeyCredentialCreationOptionsJSON, type PublicKeyCredentialRequestOptionsJSON } from "@simplewebauthn/browser";
import { api } from "./api";

export const fingerprintSupported = browserSupportsWebAuthn();

const plain = (e: unknown): never => {
  const name = (e as Error).name;
  if (name === "InvalidStateError") throw new Error("This phone is already set up.");
  if (name === "NotAllowedError" || name === "AbortError") throw new Error("The fingerprint check was cancelled or timed out. Please try again.");
  throw e;
};

/** Asks the phone for a fingerprint, face or screen lock, and returns its signed answer for the server. */
export const askFingerprint = async (optionsPath: string) => {
  const optionsJSON = await api<PublicKeyCredentialRequestOptionsJSON>(optionsPath, { method: "POST" });
  return startAuthentication({ optionsJSON }).catch(plain);
};

export async function setUpFingerprint(currentPassword: string) {
  const optionsJSON = await api<PublicKeyCredentialCreationOptionsJSON>("/auth/fingerprint/set-up-options", { body: { currentPassword } });
  await api("/auth/fingerprint", { body: await startRegistration({ optionsJSON }).catch(plain) });
}
