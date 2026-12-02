import type { AuditInput, EvlogError } from "evlog";
import { defineAuditCatalog } from "evlog/catalog";
import type { AppErrorCode } from "@/lib/errors/catalog";
import { appFailure, useLogger as getRequestLogger } from "@/lib/logs/evlog";

export const accountAudit = defineAuditCatalog("account", {
  CREATE: { target: "user" },
});

export const membershipAudit = defineAuditCatalog("membership", {
  ADD: { target: "organization" },
  INVITE: { target: "organization" },
  REMOVE: { target: "organization" },
});

interface AuditSubject {
  invitationId?: string;
  userId?: string;
}

export async function auditPrivilegedAction<T>(
  action: (
    input: Omit<AuditInput, "action" | "target"> & {
      target?: { id: string };
    }
  ) => AuditInput,
  fallback: () => EvlogError & { code: AppErrorCode },
  perform: (
    setTarget: (id: string, subject?: AuditSubject) => void
  ) => Promise<T>
) {
  const log = getRequestLogger();
  let target: ({ id: string } & AuditSubject) | undefined;

  function record(
    outcome: NonNullable<AuditInput["outcome"]>,
    reason?: AppErrorCode
  ) {
    const { userId } = log.getContext();
    log.audit?.(
      action({
        actor:
          typeof userId === "string"
            ? { id: userId, type: "user" }
            : { id: "anonymous", type: "api" },
        outcome,
        reason,
        target,
      })
    );
  }

  try {
    const result = await perform((id, subject) => {
      target = { id, ...subject };
    });
    record("success");
    return result;
  } catch (error) {
    const failure = appFailure(error, fallback);
    record(
      failure.status === 401 || failure.status === 403 ? "denied" : "failure",
      failure.code
    );
    throw failure;
  }
}
