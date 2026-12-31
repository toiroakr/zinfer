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
  dir = realpathSync(mkdtempSync(join(tmpdir(), "zinfer-mapper-")));
  // The real manifest, except that the mapper runs from source so no build is needed.
  const { contentMapper } = manifest.typescript;
  write(
    "node_modules/zinfer/package.json",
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
      contentMappers: [{ package: "zinfer", ...(options && { options }) }],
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

  it("types an import of a .zinfer file, and follows edits of what its schema uses", () => {
    configure({ suffix: "Schema", mergeSame: true, withDescriptions: true });
    write("src/role.ts", `export interface Role { admin: boolean }`);
    write(
      "src/user.schema.ts",
      `import { z } from "zod";
import type { Role } from "./role.js";
export const UserSchema = z.object({ name: z.string().describe("Full name") });
export const RoleSchema: z.ZodType<{ role: Role }> = z.any();
export const DateSchema = z.object({ at: z.string().transform((s) => new Date(s)) });
`,
    );
    write("src/user.zinfer", `export * from "./user.schema.js";`);
    write(
      "src/main.ts",
      `import type { User, Role, DateInput, DateOutput } from "./user.zinfer";
export const user: User = { name: "a" };
export const role: Role = { role: { admin: true } };
export const date = (input: DateInput): DateOutput => ({ at: new Date(input.at) });
`,
    );
    expect(typeCheck()).toBe("");
    const types = emitted("user.d.zinfer.ts");
    expect(types).toContain("/** Full name */");
    expect(types).toContain(`import("./role.js").Role`);

    write("src/role.ts", `export interface Role { admin: "yes" }`);
    expect(typeCheck()).toMatch(/src\/main\.ts\(3,\d+\): error TS2322/);
  }, 60_000);

  it("imports a recursive type from the .zinfer file that declares it", () => {
    configure({ suffix: "Schema", mergeSame: true });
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
      "src/tree.schema.ts",
      `import { z } from "zod";
import { NodeSchema } from "./node.schema.js";
export const TreeSchema = z.object({ root: NodeSchema });
export const OtherSchema = z.string();
`,
    );
    write("src/types/node.zinfer", `export * from "../node.schema.js";`);
    write("src/tree.zinfer", `export { TreeSchema } from "./tree.schema.js";`);
    write(
      "src/main.ts",
      `import type { Tree } from "./tree.zinfer";
export const tree: Tree = { root: { name: "a", children: { b: { name: 1, children: {} } } } };
`,
    );
    expect(typeCheck()).toMatch(/^src\/main\.ts\(2,\d+\): error TS2322[^\n]*\n$/);
    const types = emitted("tree.d.zinfer.ts");
    expect(types).toContain(`import type { Node } from "./types/node.zinfer"`);
    expect(types).not.toContain("Other");
  }, 60_000);

  it("reports problems where they are written", () => {
    configure({ sufix: "Schema" });
    write("src/a.schema.ts", `export const notASchema = 1;`);
    write("src/a.zinfer", `export * from "./a.schema.js";`);
    write("src/b.zinfer", `export { Missing } from "./a.schema.js";`);
    const output = typeCheck();
    expect(output).toContain(`src/a.zinfer(1,15): error zinfer1: "./a.schema.js" exports no Zod`);
    expect(output).toContain(`src/b.zinfer(1,10): error zinfer1:`);
    rmSync(join(dir, "src/a.zinfer"));
    rmSync(join(dir, "src/b.zinfer"));
    write("src/a.schema.ts", `import { z } from "zod"; export const A = z.string();`);
    write("src/a.zinfer", `export * from "./a.schema.js";`);
    expect(typeCheck()).toContain(`error zinfer2: Unknown option "sufix"`);
  }, 60_000);
});
