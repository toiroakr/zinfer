import { execPath } from "node:process";
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "pathe";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const packageDir = resolve(import.meta.dirname, "..");
const tsc = join(packageDir, "node_modules/typescript-native/bin/tsc");
const manifest = JSON.parse(readFileSync(join(packageDir, "package.json"), "utf8"));

let dir: string;
beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), "zinfer-mini-mapper-")));
  // The real manifest, except that the mapper runs from source so no build is needed.
  const { contentMapper } = manifest.typescript;
  write(
    "node_modules/zinfer-mini/package.json",
    JSON.stringify({
      name: manifest.name,
      version: manifest.version,
      typescript: {
        contentMapper: {
          ...contentMapper,
          exec: [
            execPath,
            join(packageDir, "node_modules/jiti/lib/jiti-cli.mjs"),
            join(packageDir, "src/content-mapper.ts"),
          ],
        },
      },
    }),
  );
  symlinkSync(
    realpathSync(join(packageDir, "node_modules/zod")),
    join(dir, "node_modules/zod"),
    "dir",
  );
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function write(path: string, content: string): void {
  const file = join(dir, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
}

function configure(options?: Record<string, unknown>): void {
  write("package.json", JSON.stringify({ type: "module" }));
  write(
    "tsconfig.json",
    JSON.stringify({
      compilerOptions: {
        strict: true,
        target: "es2022",
        module: "nodenext",
        types: [],
        skipLibCheck: true,
        verbatimModuleSyntax: true,
        noUnusedLocals: true,
        declaration: true,
        incremental: true,
        rootDir: "src",
        outDir: "out",
      },
      include: ["src"],
      contentMappers: [{ package: "zinfer-mini", ...(options && { options }) }],
    }),
  );
}

function typeCheck(): string {
  const { stdout, stderr } = spawnSync(execPath, [tsc, "-p", dir, "--runExternalCode"], {
    cwd: dir,
    encoding: "utf8",
    timeout: 60_000,
  });
  return stdout + stderr;
}

const emitted = (path: string): string => readFileSync(join(dir, "out", path), "utf8");

describe("content mapper", () => {
  it("names an executable the build emits", () => {
    expect(manifest.typescript.contentMapper.exec).toEqual(["node", "dist/content-mapper.js"]);
    expect(manifest.files).toContain("dist");
  });

  it("types an import of a .zinfer-mini file", () => {
    configure({ suffix: "Schema", mergeSame: true, withDescriptions: true });
    write(
      "src/user.schema.ts",
      `import * as z from "zod/mini";
export const UserSchema = z.object({
  name: z.string().check(z.describe("Full name")),
  age: z.optional(z.number()),
});
`,
    );
    write("src/user.zinfer-mini", `export * from "./user.schema.js";`);
    write(
      "src/main.ts",
      `import type { User } from "./user.zinfer-mini";
export const user: User = { name: "a", age: "b" };
`,
    );
    expect(typeCheck()).toMatch(/^src\/main\.ts\(2,\d+\): error TS2322[^\n]*\n$/);
    expect(emitted("user.d.zinfer-mini.ts")).toContain("/** Full name */");
  }, 60_000);
});
