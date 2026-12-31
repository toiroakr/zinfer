import { execPath } from "node:process";
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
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
  dir = realpathSync(mkdtempSync(join(tmpdir(), "zinfer-mapper-")));
  // The real manifest, except that the mapper runs from source so no build is needed.
  const { contentMapper } = manifest.typescript;
  write(
    "node_modules/zinfer/package.json",
    JSON.stringify({
      name: manifest.name,
      version: manifest.version,
      exports: manifest.exports,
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
  write("node_modules/zinfer/types.zinfer", readFileSync(join(packageDir, "types.zinfer"), "utf8"));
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

function configure(config: Record<string, unknown>): void {
  write("package.json", JSON.stringify({ type: "module", zinfer: config }));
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
      contentMappers: [{ package: "zinfer" }],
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
      extensions: [".zinfer"],
    });
    expect(manifest.files).toEqual(expect.arrayContaining(["dist", "types.zinfer"]));
  });

  it("types an import of zinfer/types, and follows edits of what the schemas use", () => {
    configure({
      include: ["src/**/*.schema.ts"],
      suffix: "Schema",
      mergeSame: true,
      withDescriptions: true,
    });
    write("src/role.ts", `export interface Role { admin: boolean }`);
    write(
      "src/user.schema.ts",
      `import { z } from "zod";
import type { Role } from "./role.js";
export const UserSchema = z.object({
  name: z.string().describe("Full name"),
  id: z.string().brand<"Id">(),
});
export const RoleSchema: z.ZodType<{ role: Role }> = z.any();
export const DateSchema = z.object({ at: z.string().transform((s) => new Date(s)) });
`,
    );
    write(
      "src/main.ts",
      `import type { UserInput, Role, DateInput, DateOutput } from "zinfer/types";
export const user: UserInput = { name: "a", id: "b" };
export const role: Role = { role: { admin: true } };
export const date = (input: DateInput): DateOutput => ({ at: new Date(input.at) });
`,
    );
    expect(typeCheck()).toBe("");
    // TypeScript emits nothing for the file inside the package.
    expect(readdirSync(join(dir, "out")).filter((name) => name.includes("types"))).toEqual([]);

    write("src/role.ts", `export interface Role { admin: "yes" }`);
    expect(typeCheck()).toMatch(/^src\/main\.ts\(3,\d+\): error TS2322[^\n]*\n$/);
  }, 60_000);

  it("shares a recursive type between schema modules", () => {
    configure({ include: ["src/**/*.schema.ts"], suffix: "Schema", mergeSame: true });
    write(
      "src/node.schema.ts",
      `import { z } from "zod";
export const NodeSchema = z.object({
  name: z.string(),
  get children() { return z.record(z.string(), NodeSchema); },
});
`,
    );
    write(
      "src/tree/tree.schema.ts",
      `import { z } from "zod";
import { NodeSchema } from "../node.schema.js";
export const TreeSchema = z.object({ root: NodeSchema });
`,
    );
    write(
      "src/main.ts",
      `import type { Node, Tree } from "zinfer/types";
export const node = (tree: Tree): Node => tree.root;
export const tree: Tree = { root: { name: "a", children: { b: { name: 1, children: {} } } } };
`,
    );
    expect(typeCheck()).toMatch(/^src\/main\.ts\(3,\d+\): error TS2322[^\n]*\n$/);
  }, 60_000);

  it("explains a missing include", () => {
    configure({});
    write("src/main.ts", `export type { User } from "zinfer/types";`);
    expect(typeCheck()).toContain(`error zinfer1: No schema files are configured; set "include"`);
  }, 60_000);
});
