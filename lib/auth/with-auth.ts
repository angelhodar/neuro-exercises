import type { NextRequest } from "next/server";
import { AuthError, requireAuth } from "@/lib/auth/require-auth";
import type { AuthUser } from "@/lib/auth/require-auth";

interface AuthContext<T = unknown> {
  params: T;
  user: AuthUser;
}

type AuthenticatedHandler<T> = (
  request: NextRequest,
  context: AuthContext<T>
) => Promise<Response> | Response;

interface WithAuthOptions {
  onAuthError?: (error: AuthError) => Response;
}

export function withAuth<T = unknown>(
  handler: AuthenticatedHandler<T>,
  { onAuthError }: WithAuthOptions = {}
) {
  return async (
    request: NextRequest,
    context: { params: T }
  ): Promise<Response> => {
    try {
      const user = await requireAuth(request.headers);
      return await handler(request, { params: context.params, user });
    } catch (error) {
      if (!(error instanceof AuthError)) {
        throw error;
      }
      return (
        onAuthError?.(error) ??
        Response.json({ error: error.message }, { status: error.status })
      );
    }
  };
}
