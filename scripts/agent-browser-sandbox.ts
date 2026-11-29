import type { Sandbox } from "@vercel/sandbox";

export const AGENT_BROWSER_IMAGE = "vercel/sandbox/node:26";

async function runInstallCommand(
  sandbox: Sandbox,
  command: string,
  args: string[]
) {
  const result = await sandbox.runCommand(command, args);
  if (result.exitCode !== 0) {
    throw new Error(
      `${command} installation failed:\n${(await result.output("both")).slice(-4000)}`
    );
  }
}

export async function installAgentBrowser(sandbox: Sandbox) {
  const { DEFAULT_AGENT_BROWSER_INSTALL_SPEC } =
    await import("@agent-browser/sandbox/vercel");
  await runInstallCommand(sandbox, "npm", [
    "install",
    "--global",
    DEFAULT_AGENT_BROWSER_INSTALL_SPEC,
  ]);
  // Use the CLI's distro-aware installer; this image doesn't have dnf.
  await runInstallCommand(sandbox, "agent-browser", ["install", "--with-deps"]);
}
