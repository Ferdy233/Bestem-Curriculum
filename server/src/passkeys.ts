import type { Request } from "express";
import { generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse, type AuthenticationResponseJSON, type RegistrationResponseJSON } from "@simplewebauthn/server";
import { z } from "zod";
import { HttpError, prisma } from "./lib.js";

/**
 * Fingerprint or face checks, done by the phone itself ("passkeys"). The phone keeps the fingerprint and a private key;
 * we keep only the matching public key, and check the phone's signature on a one-time question.
 */
const CHALLENGE_MS = 5 * 60_000;
/** The site as the browser sees it. A phone only answers for the address it was set up on. */
const site = (req: Request) => ({ rpID: req.hostname, origin: `${req.protocol}://${req.headers.host}` });

async function remember(challenge: string) {
  await prisma.challenge.deleteMany({ where: { expiresAt: { lt: new Date() } } });
  await prisma.challenge.create({ data: { id: challenge, expiresAt: new Date(Date.now() + CHALLENGE_MS) } });
}
/** Each question can be answered once. */
const useOnce = async (challenge: string) => (await prisma.challenge.deleteMany({ where: { id: challenge, expiresAt: { gt: new Date() } } })).count === 1;

/** For the log: the person is only told to try again. */
const refused = (e: Error) => void console.error("Fingerprint refused:", e.message);

/** What the phone sends back. The library checks the contents; this only stops oversized or misshapen ones. */
export const phoneAnswer = z.object({ id: z.string().min(1).max(1400), rawId: z.string().max(1400), type: z.literal("public-key"), response: z.record(z.unknown()), clientExtensionResults: z.record(z.unknown()).default({}) }).passthrough();
export type PhoneAnswer = z.infer<typeof phoneAnswer>;

export async function setUpOptions(req: Request) {
  const { id, name, email } = req.user!;
  const mine = await prisma.passkey.findMany({ where: { userId: id }, select: { id: true } });
  const options = await generateRegistrationOptions({
    rpName: "BeSTEM", rpID: site(req).rpID, userID: new TextEncoder().encode(id), userName: email, userDisplayName: name, excludeCredentials: mine,
    authenticatorSelection: { authenticatorAttachment: "platform", residentKey: "required", userVerification: "required" },
  });
  await remember(options.challenge);
  return options;
}

export async function setUp(req: Request, answer: PhoneAnswer) {
  const { rpID, origin } = site(req);
  const r = await verifyRegistrationResponse({ response: answer as unknown as RegistrationResponseJSON, expectedChallenge: useOnce, expectedOrigin: origin, expectedRPID: rpID }).catch(refused);
  if (!r?.verified) throw new HttpError(400, "The fingerprint wasn't set up. Please try again.");
  const { id, publicKey, counter } = r.registrationInfo.credential;
  await prisma.passkey.create({ data: { id, userId: req.user!.id, publicKey: Buffer.from(publicKey).toString("base64url"), counter } });
}

/** `userId` limits the question to one person's own phones; left out, the phone offers whoever is saved on it. */
export async function checkOptions(req: Request, userId?: string) {
  const mine = userId ? await prisma.passkey.findMany({ where: { userId }, select: { id: true } }) : [];
  const options = await generateAuthenticationOptions({ rpID: site(req).rpID, userVerification: "required", allowCredentials: mine });
  await remember(options.challenge);
  return options;
}

/** The id of the person whose fingerprint this is, or an error. */
export async function checkFingerprint(req: Request, answer: PhoneAnswer) {
  const { rpID, origin } = site(req);
  const key = await prisma.passkey.findUnique({ where: { id: answer.id } });
  if (!key) throw new HttpError(400, "This phone's fingerprint isn't set up for BeSTEM. Use your password, then set it up under My account.");
  const r = await verifyAuthenticationResponse({
    response: answer as unknown as AuthenticationResponseJSON, expectedChallenge: useOnce, expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: true,
    credential: { id: key.id, publicKey: new Uint8Array(Buffer.from(key.publicKey, "base64url")), counter: key.counter },
  }).catch(refused);
  if (!r?.verified) throw new HttpError(400, "The fingerprint check didn't work. Please try again.");
  await prisma.passkey.update({ where: { id: key.id }, data: { counter: r.authenticationInfo.newCounter } });
  return key.userId;
}
