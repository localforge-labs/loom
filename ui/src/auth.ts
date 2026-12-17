import { createAuthClient } from "@neon/neon-js/auth";
import type { Account } from "./api";

// Public endpoint for the account service. This URL is not a secret.
const authUrl = "https://ep-lucky-union-biycx2no.neonauth.c-5.ap-southeast-1.aws.neon.tech/neondb/auth";

export const dataApiUrl = authUrl
  .replace(".neonauth.", ".apirest.")
  .replace(/\/auth$/, "/rest/v1");

export const authClient = createAuthClient(authUrl);

type NeonAccount = {
  id: string;
  email: string;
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
  if (result.error) throw new Error(result.error.message || "Could not check your Loom account.");
  if (!result.data?.user) return null;
  const accounts = await authClient.listAccounts();
  const linkedProviders = accounts.error
    ? []
    : accounts.data.map((account) => account.providerId);
  return accountFromNeonUser(result.data.user, linkedProviders);
}
