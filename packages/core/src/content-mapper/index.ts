import type { CLIOptionsBase, CliBindings } from "../cli-runner.js";
import type { InferConfig } from "../config-loader.js";
import { createContentMapperHandlers } from "./handlers.js";
import { ReopenSignal } from "./reopen-signal.js";
import { serveJsonRpc } from "./rpc.js";

/** Serves a TypeScript content mapper on stdin/stdout until TypeScript closes the pipe. */
export async function serveContentMapper<
  TConfig extends InferConfig,
  TCLIOptions extends CLIOptionsBase,
>(bindings: CliBindings<TConfig, TCLIOptions>): Promise<void> {
  // stdout carries the protocol, so what a schema module prints goes to stderr.
  const write = process.stdout.write.bind(process.stdout) as (chunk: Buffer) => boolean;
  process.stdout.write = process.stderr.write.bind(process.stderr);
  const signal = new ReopenSignal();
  try {
    await serveJsonRpc(createContentMapperHandlers(bindings, signal), process.stdin, write);
  } finally {
    signal.close();
  }
}
