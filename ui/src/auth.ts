import { createAuthClient } from "@neon/neon-js/auth";
import type { Account } from "./api";

// Public endpoint for the account service. This URL is not a secret.
const authUrl = "https://ep-lucky-union-biycx2no.neonauth.c-5.ap-southeast-1.aws.neon.tech/neondb/auth";

export const dataApiUrl = authUrl
  .replace(".neonauth.", ".apirest.")
  .replace(/\/auth$/, "/rest/v1");

export const authClient = createAuthClient(authUrl);

async function requestEmailOtp(path: string, body: Record<string, string>) {
  const response = await fetch(`${authUrl}/${path}`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => null) as { message?: string; error?: string } | null;
  if (!response.ok || data?.error) {
    throw new Error(data?.message || data?.error || "The email verification request failed.");
  }
}

export function sendEmailVerificationCode(email: string) {
  return requestEmailOtp("email-otp/send-verification-otp", {
    email,
    type: "email-verification",
  });
}

export function verifyEmailCode(email: string, otp: string) {
  return requestEmailOtp("email-otp/verify-email", { email, otp });
}

type NeonAccount = {
  id: string;
  email: string;
  emailVerified?: boolean;
  name?: string | null;
  image?: string | null;
  createdAt?: Date | string;
};

export function accountFromNeonUser(user: NeonAccount, linkedProviders: string[] = []): Account {
  const createdAt = user.createdAt;
  const createdAtMs =
    createdAt instanceof Date
      ? createdAt.getTime()
      : typeof createdAt === "string"
        ? Date.parse(createdAt) || 0
        : 0;
  return {
    id: user.id,
    email: user.email,
    email_verified: user.emailVerified ?? false,
    name: user.name || "",
    image: user.image || null,
    created_at: createdAtMs,
    profile_sync_available: true,
    auth_source: "neon",
    linked_providers: linkedProviders,
  };
}

export async function getSignedInAccount(): Promise<Account | null> {
  const result = await authClient.getSession();
  if (result.error) throw new Error(result.error.message || "Could not check your CrewBot account.");
  if (!result.data?.user) return null;
  const accounts = await authClient.listAccounts();
  const linkedProviders = accounts.error
    ? []
    : accounts.data.map((account) => account.providerId);
  return accountFromNeonUser(result.data.user, linkedProviders);
}
