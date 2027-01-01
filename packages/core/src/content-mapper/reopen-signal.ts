import { mkdirSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir, userInfo } from "node:os";
import { join } from "pathe";
import { logDebugError } from "../logger.js";

/** Past the interval in which TypeScript merges file changes into one update. */
const DELAY_MS = 1000;
/** TypeScript does not watch directories close to the root, so go deeper than any tmpdir. */
const NESTING = "a/b/c/d/e";

/**
 * A watched file the mapper writes to make TypeScript open its projects again.
 *
 * TypeScript asks which files to watch only when it opens a project, so a
 * schema file created later goes unnoticed until then.
 */
export class ReopenSignal {
  /**
   * Path to return among a project's watched files; created by the first request.
   * Missing without a writable tmpdir: then only the reopening is lost.
   */
  readonly file: string | undefined;
  private timer: NodeJS.Timeout | undefined;

  constructor() {
    this.file = this.attempt(() => {
      // A container can run as a user without a name.
      const user = process.getuid?.() ?? userInfo().username;
      // TypeScript watches only a directory that exists, so all processes of a user share one.
      const dir = join(realpathSync(tmpdir()), `content-mapper-${user}`, NESTING);
      mkdirSync(dir, { recursive: true, mode: 0o700 });
      removeStale(dir);
      return join(dir, String(process.pid));
    });
  }

  /** Asks TypeScript to open the projects again, shortly. */
  request(): void {
    const { file } = this;
    if (!file) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.attempt(() => {
        // Creating the file anew never writes through a link somebody else put there.
        rmSync(file, { force: true });
        writeFileSync(file, "", { flag: "wx" });
      });
    }, DELAY_MS);
    // A one-off compilation ends without waiting for it.
    this.timer.unref();
  }

  close(): void {
    clearTimeout(this.timer);
    const { file } = this;
    if (file) this.attempt(() => rmSync(file, { force: true }));
  }

  private attempt<T>(operation: () => T): T | undefined {
    try {
      return operation();
    } catch (error) {
      logDebugError("Cannot signal TypeScript", error);
      return undefined;
    }
  }
}

/** Removes the files of processes that are gone: TypeScript stops a mapper without a chance to. */
function removeStale(dir: string): void {
  for (const name of readdirSync(dir)) {
    const pid = Number(name);
    if (!Number.isInteger(pid) || pid <= 0) continue;
    try {
      process.kill(pid, 0);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ESRCH")
        rmSync(join(dir, name), { force: true });
    }
  }
}
