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
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

const packageDir = resolve(import.meta.dirname, "..");
const tsc = join(packageDir, "node_modules/typescript-native/bin/tsc");
const mapperFromSource = [
  join(packageDir, "node_modules/jiti/lib/jiti-cli.mjs"),
  join(packageDir, "src/content-mapper.ts"),
];
const manifest = JSON.parse(readFileSync(join(packageDir, "package.json"), "utf8"));

let dir: string;
// TypeScript gives a mapper 5 seconds to start, which transpiling it can take on a busy machine.
beforeAll(() => {
  spawnSync(execPath, mapperFromSource, { input: "" });
}, 60_000);
beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), "vinfer-mapper-")));
  // The real manifest, except that the mapper runs from source so no build is needed.
  const { contentMapper } = manifest.typescript;
  write(
    "node_modules/vinfer/package.json",
    JSON.stringify({
      name: manifest.name,
      version: manifest.version,
      exports: manifest.exports,
      typescript: {
        contentMapper: {
          ...contentMapper,
          exec: [execPath, ...mapperFromSource],
        },
      },
    }),
  );
  for (const file of ["types.d.ts", "types.vinfer"]) {
    write(`node_modules/vinfer/${file}`, readFileSync(join(packageDir, file), "utf8"));
  }
  symlinkSync(
    realpathSync(join(packageDir, "node_modules/valibot")),
    join(dir, "node_modules/valibot"),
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

function configure(config: Record<string, unknown>): void {
  write("package.json", JSON.stringify({ type: "module", vinfer: config }));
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
      contentMappers: [{ package: "vinfer" }],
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

describe("content mapper", () => {
  it("ships what its manifest names", () => {
    expect(manifest.typescript.contentMapper).toMatchObject({
      exec: ["node", "dist/content-mapper.js"],
      extensions: [".vinfer"],
    });
    expect(manifest.files).toEqual(expect.arrayContaining(["dist", "types.d.ts", "types.vinfer"]));
  });

  it("types an import of vinfer/types from the configured schemas", () => {
    configure({
      include: ["src/*.schema.ts"],
      suffix: "Schema",
      mergeSame: true,
      withDescriptions: true,
    });
    write(
      "src/user.schema.ts",
      `import * as v from "valibot";
export const UserSchema = v.object({
  name: v.pipe(v.string(), v.description("Full name")),
  age: v.optional(v.number()),
});
`,
    );
    write(
      "src/main.ts",
      `import type { User } from "vinfer/types";
export const user: User = { name: "a", age: "b" };
`,
    );
    expect(typeCheck()).toMatch(/^src\/main\.ts\(2,\d+\): error TS2322[^\n]*\n$/);
  }, 60_000);
});
