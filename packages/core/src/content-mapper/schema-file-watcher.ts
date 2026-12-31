import { watch, type FSWatcher } from "node:fs";
import { glob } from "glob";
import { resolve } from "pathe";
import { logDebugError } from "../logger.js";
import { findSchemaFiles, type SchemaSearch } from "./project.js";

/** Long enough for a one-off compilation to end first, and for a burst of changes to settle. */
const DELAY_MS = 500;

/** The part of a glob pattern before its first wildcard, as a directory. */
function staticDirectory(pattern: string): string {
  const segments = pattern.split("/");
  const wildcard = segments.findIndex((segment) => /[*?[\]{}()!]/.test(segment));
  return segments.slice(0, wildcard < 0 ? -1 : wildcard).join("/") || ".";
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
    // Watch first, so that a file created during the search below is not missed.
    for (const dir of await this.directories()) this.watch(dir);
    const files = await findSchemaFiles(this.search);
    if (this.closed || files.join("\0") === this.known.join("\0")) return;
    this.onChange();
  }

  private async directories(): Promise<string[]> {
    const nested = await Promise.all(
      this.search.include.map((pattern) => {
        const root = resolve(this.search.baseDir, staticDirectory(pattern));
        const deep = pattern.includes("**");
        return glob(deep ? "**/" : "{.,*/}", {
          cwd: root,
          absolute: true,
          ignore: ["**/node_modules/**"],
        });
      }),
    );
    return [...new Set(nested.flat())];
  }

  private watch(dir: string): void {
    if (this.closed || this.watchers.has(dir)) return;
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
