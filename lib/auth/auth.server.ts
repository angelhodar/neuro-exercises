import { betterAuth } from "better-auth";
import type { BetterAuthOptions } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { admin } from "better-auth/plugins/admin";
import { organization } from "better-auth/plugins/organization";
import { config } from "@/lib/config";
import { db } from "@/lib/db/index";
import * as schema from "@/lib/db/schema";
import { getE2ERateLimitRules } from "@/lib/e2e/access";

function getAuthBaseURL(): BetterAuthOptions["baseURL"] {
  const configuredURL = config.BETTER_AUTH_URL ?? config.BETTER_AUTH_BASE_URL;
  if (configuredURL || config.VERCEL_ENV !== "preview") {
    return configuredURL;
  }

  const allowedHosts = [config.VERCEL_URL, config.VERCEL_BRANCH_URL].filter(
    (host) => host !== undefined
  );
  const [primaryHost] = allowedHosts;
  if (primaryHost) {
    return {
      allowedHosts,
      fallback: `https://${primaryHost}`,
      protocol: "https",
    };
  }
}

export const auth = betterAuth({
  baseURL: getAuthBaseURL(),
  database: drizzleAdapter(db, {
    provider: "pg",
    schema: {
      ...schema,
      account: schema.accounts,
      invitation: schema.invitation,
      member: schema.member,
      organization: schema.organization,
      session: schema.sessions,
      user: schema.users,
      verification: schema.verifications,
    },
  }),
  emailAndPassword: {
    disableSignUp: true,
    enabled: true,
  },
  plugins: [
    organization({
      invitationExpiresIn: 7 * 24 * 60 * 60,
      organizationHooks: {
        beforeCreateOrganization: ({ user }) =>
          Promise.resolve({ data: { creatorId: user.id } }),
      },
      requireEmailVerificationOnInvitation: true,
      schema: {
        organization: {
          additionalFields: {
            creatorId: {
              input: false,
              required: false,
              returned: false,
              type: "string",
            },
          },
        },
      },
    }),
    admin(),
    nextCookies(),
  ],
  rateLimit: {
    customRules: getE2ERateLimitRules(),
    storage: "database",
  },
  session: {
    cookieCache: {
      enabled: true,
      maxAge: 5 * 60,
    },
  },
});
