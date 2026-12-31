import { mkdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir, userInfo } from "node:os";
import { join } from "node:path";
import { logDebugError } from "../logger.js";

/** Past the interval in which TypeScript merges file changes into one update. */
const DELAY_MS = 1000;
/** TypeScript does not watch directories close to the root, so go deeper than any tmpdir. */
const NESTING = "a/b/c/d/e";

/**
 * A watched file the mapper writes to make TypeScript open its projects again.
 *
 * TypeScript asks which files to watch only when it opens a project, so the
 * schema modules of a mapped file created later go unwatched until then.
 */
export class ReopenSignal {
  /** Path to return among a project's watched files; created by the first request. */
  readonly file: string;
  private timer: NodeJS.Timeout | undefined;

  constructor() {
    // TypeScript watches only a directory that exists, and stops a mapper without letting it
    // clean up, so every process of a user shares one directory.
    const dir = join(realpathSync(tmpdir()), `content-mapper-${userInfo().username}`, NESTING);
    this.file = join(dir, String(process.pid));
    this.attempt(() => mkdirSync(dir, { recursive: true, mode: 0o700 }));
  }

  /** Asks TypeScript to open the projects again, shortly. */
  request(): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.attempt(() => {
        // Creating the file anew never writes through a link somebody else put there.
        rmSync(this.file, { force: true });
        writeFileSync(this.file, "", { flag: "wx" });
      });
    }, DELAY_MS);
    // A one-off compilation ends without waiting for it.
    this.timer.unref();
  }

  close(): void {
    clearTimeout(this.timer);
    this.attempt(() => rmSync(this.file, { force: true }));
  }

  /** Without a writable tmpdir only the reopening is lost, so types still work. */
  private attempt(operation: () => void): void {
    try {
      operation();
    } catch (error) {
      logDebugError("Cannot signal TypeScript", error);
    }
  }
}
