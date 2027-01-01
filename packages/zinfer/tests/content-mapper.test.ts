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
import { build } from "tsdown";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { zinferTypes } from "../src/rolldown.js";

const packageDir = resolve(import.meta.dirname, "..");
const tsc = join(packageDir, "node_modules/typescript-native/bin/tsc");
const mapperFromSource = [
  join(packageDir, "node_modules/jiti/lib/jiti-cli.mjs"),
  join(packageDir, "src/content-mapper.ts"),
];
const manifest = JSON.parse(readFileSync(join(packageDir, "package.json"), "utf8"));

let root: string;
let dir: string;
// TypeScript gives a mapper 5 seconds to start, which transpiling it can take on a busy machine.
beforeAll(() => {
  spawnSync(execPath, mapperFromSource, { input: "" });
}, 60_000);
beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "zinfer-mapper-")));
  dir = join(root, "app");
  // Linked from elsewhere, where "zod" does not resolve, as an isolated install can have it.
  const store = "../store/node_modules/zinfer";
  // The real manifest, except that the mapper runs from source so no build is needed.
  const { contentMapper } = manifest.typescript;
  write(
    `${store}/package.json`,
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
  for (const file of ["types.d.ts", "types.zinfer"]) {
    write(`${store}/${file}`, readFileSync(join(packageDir, file), "utf8"));
  }
  mkdirSync(join(dir, "node_modules"), { recursive: true });
  symlinkSync(join(dir, store), join(dir, "node_modules/zinfer"), "dir");
  symlinkSync(
    realpathSync(join(packageDir, "node_modules/zod")),
    join(dir, "node_modules/zod"),
    "dir",
  );
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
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
    expect(manifest.files).toEqual(expect.arrayContaining(["dist", "types.d.ts", "types.zinfer"]));
    expect(manifest.exports["./rolldown"].default).toBe("./dist/rolldown.js");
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
(globalThis as any).process.stdout.write("not for the mapper's output");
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
      `import type { z } from "zod";
import type { UserInput, UserOutput, Role, DateInput, DateOutput } from "zinfer/types";
import type { UserSchema } from "./user.schema.js";
export const user: UserInput = { name: "a", id: "b" };
export const branded = (output: z.output<typeof UserSchema>): UserOutput => output;
// @ts-expect-error a brand is not a plain string
export const unbranded: UserOutput["id"] = "b";
export const role: Role = { role: { admin: true } };
export const date = (input: DateInput): DateOutput => ({ at: new Date(input.at) });
`,
    );
    expect(typeCheck()).toBe("");
    // TypeScript emits nothing for the file inside the package.
    expect(readdirSync(join(dir, "out")).filter((name) => name.includes("types"))).toEqual([]);

    write("src/role.ts", `export interface Role { admin: "yes" }`);
    expect(typeCheck()).toMatch(/^src\/main\.ts\(8,\d+\): error TS2322[^\n]*\n$/);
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

  it("puts the types into bundled declarations", async () => {
    configure({ include: ["src/schemas.ts"], suffix: "Schema", mergeSame: true });
    const tsconfig = JSON.parse(readFileSync(join(dir, "tsconfig.json"), "utf8"));
    delete tsconfig.compilerOptions.outDir;
    delete tsconfig.compilerOptions.rootDir;
    write("tsconfig.json", JSON.stringify(tsconfig));
    write(
      "src/schemas.ts",
      `import { z } from "zod"; export const UserSchema = z.object({ name: z.string() });`,
    );
    write(
      "src/index.ts",
      `import type { User } from "zinfer/types"; export const user = (): User => ({ name: "a" });`,
    );
    for (const unbundle of [true, false]) {
      await build({
        config: false,
        cwd: dir,
        entry: "src/index.ts",
        outDir: `dist-${unbundle}`,
        unbundle,
        root: dir,
        logLevel: "silent",
        dts: {
          dtsOnly: true,
          generator: "tsgo",
          tsgo: {
            runExternalCode: true,
            // The installed "typescript" can be older than content mappers.
            moduleUrl: import.meta.resolve("typescript-native"),
          },
        },
        deps: { dts: { alwaysBundle: ["zinfer/types"] } },
        ...(unbundle
          ? { plugins: [zinferTypes()] }
          : {
              format: ["esm", "cjs"],
              inputOptions: (options) => ({
                ...options,
                plugins: [options.plugins, zinferTypes()],
              }),
            }),
      });
      const files = readdirSync(join(dir, `dist-${unbundle}`), { recursive: true }) as string[];
      const output = files.filter((file) => /\.d\.[cm]ts$/.test(file));
      for (const extension of unbundle ? [".d.mts"] : [".d.mts", ".d.cts"]) {
        expect(output.some((file) => file.endsWith(extension))).toBe(true);
      }
      const text = output.map((file) => readFileSync(join(dir, `dist-${unbundle}`, file), "utf8"));
      expect(text.join("\n")).toContain("name: string;");
      expect(text.join("\n")).not.toContain('zinfer/types"');
      expect(files.join("\n")).not.toContain("node_modules");
    }
  });

  it("explains a missing include", () => {
    configure({});
    write("src/main.ts", `export type { User } from "zinfer/types";`);
    expect(typeCheck()).toContain(`error zinfer1: No schema files are configured; set "include"`);
  }, 60_000);
});
