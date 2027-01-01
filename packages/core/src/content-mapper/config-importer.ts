import { spawn } from "node:child_process";
import type { Readable } from "node:stream";
import { text } from "node:stream/consumers";
import { fileURLToPath, pathToFileURL } from "node:url";
import { resolve } from "pathe";

/** Imports the module named by its last argument, and reports on fd 3 to leave stdout to the module. */
const SCRIPT = `
import { writeFileSync } from "node:fs";
import * as nodeModule from "node:module";
const urls = [];
nodeModule.registerHooks?.({
  resolve(specifier, context, next) {
    const resolved = next(specifier, context);
    urls.push(resolved.url);
    return resolved;
  },
});
let report;
try {
  const module = await import(process.argv.at(-1));
  report = { config: module.default || { ...module } };
} catch (error) {
  report = { error: error instanceof Error ? error.message : String(error) };
}
writeFileSync(3, JSON.stringify({ ...report, urls }));
process.exit();
`;

interface Report {
  config?: unknown;
  error?: string;
  urls: string[];
}

/**
 * Imports a config module in a process of its own, as Node never evaluates a
 * module, or anything that module imports, a second time in one process.
 *
 * @param onImport - Called with each file outside `node_modules` that was
 * imported, also when the import fails
 * @returns The configuration as far as JSON can represent it
 */
export async function importConfig(
  configPath: string,
  onImport: (file: string) => void,
): Promise<unknown> {
  const child = spawn(
    process.execPath,
    ["--input-type=module", "--eval", SCRIPT, "--", pathToFileURL(configPath).href],
    // What the config prints goes to stderr: stdout carries the protocol.
    { stdio: ["ignore", 2, 2, "pipe"], windowsHide: true },
  );
  const exited = new Promise<number | null>((done, fail) => {
    child.once("error", fail);
    child.once("close", done);
  });
  const [output, code] = await Promise.all([text(child.stdio[3] as Readable), exited]);
  if (!output) throw new Error(`the process reading it exited with code ${code}`);
  const report = JSON.parse(output) as Report;
  for (const url of report.urls) {
    if (!url.startsWith("file:")) continue;
    const file = resolve(fileURLToPath(url));
    if (!file.includes("/node_modules/")) onImport(file);
  }
  if (report.error !== undefined) throw new Error(report.error);
  return report.config;
}
