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
  // stdout carries the protocol; a config or schema module that logs must not write to it.
  console.log = console.info = console.debug = console.error;
  const signal = new ReopenSignal();
  try {
    await serveJsonRpc(createContentMapperHandlers(bindings, signal), process.stdin, (chunk) =>
      process.stdout.write(chunk),
    );
  } finally {
    signal.close();
  }
}
