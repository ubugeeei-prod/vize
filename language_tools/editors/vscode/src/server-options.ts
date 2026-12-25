import { type Executable, type ServerOptions, TransportKind } from "vscode-languageclient/node.js";
import { serverProcessEnv } from "./corsa-runtime.js";
import { languageServerPath, serverInvocation } from "./server-command.js";

export function createServerOptions(
  serverPath: string,
  env: NodeJS.ProcessEnv = process.env,
): ServerOptions {
  const invocation = serverInvocation(serverPath, env);
  const server = invocation.args.length === 0 ? languageServerPath(serverPath) : undefined;
  const command = server ?? invocation.command;
  const args = server ? [] : [...invocation.args, "lsp"];
  const run: Executable = {
    command,
    args,
    transport: TransportKind.stdio,
    options: { env: serverProcessEnv(invocation.env, false) },
  };

  const debug: Executable = {
    command,
    args: [...args, "--debug"],
    transport: TransportKind.stdio,
    options: { env: serverProcessEnv(invocation.env, true) },
  };

  return { run, debug };
}
