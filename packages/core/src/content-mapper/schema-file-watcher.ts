import { existsSync, watch, type FSWatcher } from "node:fs";
import { glob } from "glob";
import { dirname, resolve } from "pathe";
import { logDebugError } from "../logger.js";
import { findSchemaFiles, type SchemaSearch } from "./project.js";

/** Long enough for a one-off compilation to end first, and for a burst of changes to settle. */
const DELAY_MS = 500;

/** The directories a file matching the pattern can be in: a base, and a pattern below it for each level. */
function directoryPatterns(pattern: string): { base: string; patterns: string[] } {
  const segments = pattern.split("/").slice(0, -1);
  const wildcard = segments.findIndex((segment) => /[*?[\]{}()!]/.test(segment));
  const base = segments.slice(0, wildcard < 0 ? undefined : wildcard).join("/") || ".";
  if (wildcard < 0) return { base, patterns: ["./"] };
  const nested = segments.slice(wildcard);
  // A brace or a parenthesis can enclose a slash, so such a pattern has no levels to tell apart.
  if (/[{(]/.test(pattern)) return { base, patterns: ["**/"] };
  const levels = nested.map((_, index) => `${nested.slice(0, index + 1).join("/")}/`);
  return { base, patterns: ["./", ...levels] };
}

/** The directory itself, or the closest parent that exists. */
function existingDirectory(dir: string): string {
  let existing = dir;
  while (!existsSync(existing) && dirname(existing) !== existing) existing = dirname(existing);
  return existing;
}

/**
 * Notices schema files that start or stop matching a project's `include`.
 *
 * TypeScript watches only files that exist when it opens a project, so a new
 * schema file needs the mapper to look for it.
 */
export class SchemaFileWatcher {
  private readonly watchers = new Map<string, FSWatcher>();
  private timer: NodeJS.Timeout | undefined;
  private closed = false;

  constructor(
    private readonly search: SchemaSearch,
    private readonly known: readonly string[],
    private readonly onChange: () => void,
  ) {
    this.schedule();
  }

  close(): void {
    this.closed = true;
    clearTimeout(this.timer);
    this.unwatch();
  }

  private unwatch(): void {
    for (const watcher of this.watchers.values()) watcher.close();
    this.watchers.clear();
  }

  private schedule(): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.check().catch((error: unknown) => logDebugError("Cannot look for schema files", error));
    }, DELAY_MS);
    this.timer.unref();
  }

  private async check(): Promise<void> {
    // Watch first, so that a file created during the search below is not missed. A watcher
    // stays with a directory that was deleted and created again, so none is kept.
    const dirs = await this.directories();
    this.unwatch();
    for (const dir of dirs) this.watch(dir);
    const files = await findSchemaFiles(this.search);
    if (this.closed || files.join("\0") === this.known.join("\0")) return;
    this.onChange();
  }

  private async directories(): Promise<string[]> {
    const nested = await Promise.all(
      this.search.include.map(async (pattern) => {
        const { base, patterns } = directoryPatterns(pattern);
        const root = resolve(this.search.baseDir, base);
        const existing = existingDirectory(root);
        if (existing !== root) return [existing];
        return glob(patterns, { cwd: root, absolute: true, ignore: ["**/node_modules/**"] });
      }),
    );
    return [...new Set(nested.flat())];
  }

  private watch(dir: string): void {
    if (this.closed) return;
    try {
      const watcher = watch(dir, { persistent: false }, (event) => {
        // "rename" is a file appearing or going; "change" is an edit, which TypeScript sees.
        if (event === "rename") this.schedule();
      });
      watcher.on("error", () => {
        watcher.close();
        this.watchers.delete(dir);
      });
      this.watchers.set(dir, watcher);
    } catch (error) {
      logDebugError(`Cannot watch ${dir}`, error);
    }
  }
}
