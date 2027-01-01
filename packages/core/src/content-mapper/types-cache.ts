import { createHash, randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "pathe";
import { fileURLToPath } from "node:url";

/** Entries kept: one for each tsconfig and branch in use, roughly. */
const MAX_ENTRIES = 20;

/**
 * Everything of the tool itself that output depends on.
 *
 * @param codeDir - Directory of the tool's code
 * @param compilerManifest - `package.json` of the TypeScript it extracts with
 */
export function toolFingerprint(codeDir: string, compilerManifest: string): string {
  const hash = createHash("sha256").update(process.version);
  for (const name of readdirSync(codeDir).sort()) {
    if (!/\.[cm]?[jt]s$/.test(name)) continue;
    hash.update(`\0${name}\0`).update(readFileSync(join(codeDir, name)));
  }
  return hash.update(readFileSync(compilerManifest)).digest("hex");
}

let ownFingerprint: string | undefined;
function fingerprint(): string {
  return (ownFingerprint ??= toolFingerprint(
    dirname(fileURLToPath(import.meta.url)),
    createRequire(import.meta.url).resolve("typescript-native/package.json"),
  ));
}

/** `node_modules/.cache/<tool>` of the nearest package that has dependencies installed. */
function cacheDirectory(toolName: string, projectDir: string): string | undefined {
  for (let dir = resolve(projectDir); ; dir = dirname(dir)) {
    const modules = join(dir, "node_modules");
    if (existsSync(modules)) return join(modules, ".cache", toolName);
    if (dirname(dir) === dir) return undefined;
  }
}

/** Generated types kept on disk, each under a hash of all that it was generated from. */
export class TypesCache {
  private readonly dir: string | undefined;

  /** @param identity - Fingerprint of what the types depend on, other than the tool */
  constructor(
    toolName: string,
    private readonly projectDir: string,
    private readonly identity: string,
  ) {
    this.dir = cacheDirectory(toolName, projectDir);
  }

  private entry(): string | undefined {
    if (!this.dir) return undefined;
    const key = createHash("sha256")
      .update([fingerprint(), this.projectDir, this.identity].join("\0"))
      .digest("hex");
    return join(this.dir, `${key}.ts`);
  }

  read(): string | undefined {
    try {
      const file = this.entry();
      if (!file) return undefined;
      const text = readFileSync(file, "utf8");
      const now = new Date();
      utimesSync(file, now, now);
      return text;
    } catch {
      return undefined;
    }
  }

  /** Best effort: a cache that cannot be written only costs time. */
  write(text: string): void {
    try {
      const file = this.entry();
      if (!file || !this.dir) return;
      mkdirSync(this.dir, { recursive: true });
      // Renamed into place, as several compilers can write at once.
      const partial = `${file}.${randomUUID()}.tmp`;
      writeFileSync(partial, text);
      renameSync(partial, file);
      this.prune(this.dir);
    } catch {
      // Nothing depends on the entry.
    }
  }

  private prune(dir: string): void {
    const entries = readdirSync(dir)
      .filter((name) => name.endsWith(".ts"))
      .map((name) => ({ file: join(dir, name), used: statSync(join(dir, name)).mtimeMs }))
      .sort((a, b) => b.used - a.used);
    for (const { file } of entries.slice(MAX_ENTRIES)) rmSync(file, { force: true });
  }
}
