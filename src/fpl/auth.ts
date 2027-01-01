import { getDb } from "./db.js";

export type AuthenticatedIdentity = {
  userId: string;
  token: string;
};

export class SupabaseAuthServiceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SupabaseAuthServiceError";
  }
}

export function bearerToken(authorization: string | null | undefined): string | null {
  const match = /^Bearer\s+(\S+)$/i.exec(authorization ?? "");
  const token = match?.[1];
  return token && token.length <= 8192 ? token : null;
}

export async function authenticateBearer(
  authorization: string | null | undefined
): Promise<AuthenticatedIdentity | null> {
  const token = bearerToken(authorization);
  if (!token) return null;

  const { data, error } = await getDb().auth.getUser(token);
  if (error) {
    if (error.status === 401 || error.status === 403) return null;
    throw new SupabaseAuthServiceError(`Supabase token verification failed: ${error.message}`);
  }
  if (!data.user) return null;
  return { userId: data.user.id, token };
}
