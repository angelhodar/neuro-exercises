import { createRequestLogger, initLogger } from "evlog";
import type { RequestLogger } from "evlog";

export async function runOperatorCommand(
  operation: string,
  command: (log: RequestLogger) => Promise<void>
) {
  initLogger({
    env: { service: "neurogranada" },
    pretty: !process.env.CI,
    redact: true,
  });
  const log = createRequestLogger({
    requestId: crypto.randomUUID(),
  });
  log.set({ operation, source: "cli" });
  try {
    await command(log);
    if (!log.getContext().outcome) {
      log.set({ outcome: "completed" });
    }
  } catch {
    log.error(new Error("Operator command failed"));
    log.set({ outcome: "failed" });
    process.exitCode = 1;
  } finally {
    log.emit();
  }
}
