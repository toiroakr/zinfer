import { describe, it, expect, afterEach, vi } from "vitest";
import { execFileSync } from "child_process";
import { execPath } from "process";
import { resolve, join } from "pathe";
import {
  readFileSync,
  mkdirSync,
  mkdtempSync,
  symlinkSync,
  writeFileSync,
  rmSync,
  realpathSync,
  chmodSync,
  existsSync,
  statSync,
  utimesSync,
} from "fs";
import { tmpdir } from "os";
import { runCLI } from "../src/cli-runner.js";

const cliPath = resolve(import.meta.dirname, "../src/cli.ts");
// The .bin/jiti entry is a POSIX shell script (a .cmd shim on Windows) that
// execFileSync cannot run directly without a shell; run its real JS entry
// point through the Node executable instead, which works on every platform.
const jitiCliPath = resolve(import.meta.dirname, "../node_modules/jiti/lib/jiti-cli.mjs");
const packageJsonPath = resolve(import.meta.dirname, "../package.json");
// The compiler's node_modules/.bin entry is a POSIX shell script (a .cmd shim on
// Windows) that execFileSync cannot run directly without a shell; run its
// real JS entry point through the Node executable instead.
const nativeTscPath = resolve(import.meta.dirname, "../node_modules/typescript-native/bin/tsc");

describe("cli --version", () => {
  it("should report the version from package.json instead of a hardcoded value", () => {
    const packageJson = JSON.parse(readFileSync(packageJsonPath, "utf-8"));

    const output = execFileSync(execPath, [jitiCliPath, cliPath, "--version"], {
      encoding: "utf-8",
      timeout: 60_000,
    }).trim();

    expect(output).toBe(packageJson.version);
  }, 60_000);
});

describe("cli --inline-type-references", () => {
  it("rejects a scope value commander itself doesn't recognize (--flag=value form)", () => {
    expect(() =>
      execFileSync(
        execPath,
        [jitiCliPath, cliPath, "schema.ts", "--inline-type-references=everything"],
        { encoding: "utf-8", timeout: 60_000, stdio: "pipe" },
      ),
    ).toThrowError(/Allowed choices are project, all/);
  }, 60_000);

  it("does not swallow a following positional file as the scope value in the space-separated form", () => {
    // Without disambiguateOptionalValueFlag, commander would treat
    // "schema.ts" as this option's optional value (since it doesn't look
    // like another option) and reject it via .choices() instead of
    // resolving no files matched - `--inline-type-references schema.ts`
    // has to behave like a bare flag followed by a file argument, the same
    // as if `--inline-type-references` weren't there at all.
    expect(() =>
      execFileSync(execPath, [jitiCliPath, cliPath, "--inline-type-references", "schema.ts"], {
        encoding: "utf-8",
        timeout: 60_000,
        stdio: "pipe",
      }),
    ).toThrowError(/No files matched/);
  }, 60_000);
});

describe("runCLI", () => {
  let workDir: string | undefined;
  const originalCwd = process.cwd();

  afterEach(() => {
    process.chdir(originalCwd);
    if (workDir) {
      rmSync(workDir, { recursive: true, force: true });
      workDir = undefined;
    }
  });

  it("honors a CLI custom mapping whose schema name is __proto__", async () => {
    workDir = mkdtempSync(join(tmpdir(), "zinfer-cli-prototype-map-"));
    symlinkSync(
      resolve(import.meta.dirname, "../node_modules"),
      join(workDir, "node_modules"),
      "junction",
    );
    writeFileSync(
      join(workDir, "schema.ts"),
      'import { z } from "zod";\nexport const __proto__ = z.string();\n',
    );
    process.chdir(workDir);
    await runCLI(["schema.ts"], { outDir: workDir, map: "__proto__:Custom" });
    const output = readFileSync(join(workDir, "schema.types.ts"), "utf8");
    expect(output).toContain("export type CustomInput = string");
    expect(output).not.toContain("export type __proto__Input");
  });

  it("writes generated types to outDir when called programmatically", async () => {
    workDir = mkdtempSync(join(tmpdir(), "zinfer-cli-runner-"));
    symlinkSync(
      resolve(import.meta.dirname, "../node_modules"),
      join(workDir, "node_modules"),
      "junction",
    );
    writeFileSync(
      join(workDir, "schema.ts"),
      'import { z } from "zod";\n\nexport const UserSchema = z.object({ id: z.string() });\n',
    );
    process.chdir(workDir);

    await runCLI(["schema.ts"], { outDir: workDir, suffix: "Schema" });

    const output = readFileSync(join(workDir, "schema.types.ts"), "utf-8");
    expect(output).toContain("export type UserInput");
    expect(output).toContain("id: string");
  });

  it("replaces a cross-file plain-type reference with its own structure when --inline-type-references is set with no value", async () => {
    workDir = mkdtempSync(join(tmpdir(), "zinfer-cli-runner-"));
    symlinkSync(
      resolve(import.meta.dirname, "../node_modules"),
      join(workDir, "node_modules"),
      "junction",
    );
    writeFileSync(join(workDir, "model.ts"), "export type Model = { name: string };\n");
    writeFileSync(
      join(workDir, "schema.ts"),
      'import { z } from "zod";\n' +
        'import type { Model } from "./model";\n\n' +
        "export const UserSchema: z.ZodType<Model, Model> = z.any();\n",
    );
    process.chdir(workDir);

    // commander sets `inlineTypeReferences` to `true` (not a scope string)
    // when `--inline-type-references` is passed with no value - runCLI has
    // to normalize that to `"project"` the same way the real CLI does.
    await runCLI(["schema.ts"], {
      outDir: workDir,
      suffix: "Schema",
      inlineTypeReferences: true,
    });

    const output = readFileSync(join(workDir, "schema.types.ts"), "utf-8");
    expect(output).toContain("name: string");
    expect(output).not.toContain("import(");
  });

  it("rebases import() paths when outDir is an absolute path through a symlinked directory", async () => {
    const realBase = mkdtempSync(join(tmpdir(), "zinfer-real-"));
    const linkPath = mkdtempSync(join(tmpdir(), "zinfer-link-"));
    rmSync(linkPath, { recursive: true, force: true });
    symlinkSync(realBase, linkPath, "junction");

    try {
      symlinkSync(
        resolve(import.meta.dirname, "../node_modules"),
        join(realBase, "node_modules"),
        "junction",
      );
      mkdirSync(join(realBase, "src/shared"), { recursive: true });
      mkdirSync(join(realBase, "src/schemas"), { recursive: true });
      writeFileSync(join(realBase, "src/shared/kind.ts"), 'export type Kind = "a" | "b" | "c";\n');
      writeFileSync(
        join(realBase, "src/shared/model.ts"),
        'import type { Kind } from "./kind";\n\nexport type Model = { kind: Kind; name: string };\n',
      );
      writeFileSync(
        join(realBase, "src/schemas/schema.ts"),
        'import { z } from "zod";\n' +
          'import type { Model } from "../shared/model";\n\n' +
          "export const ModelSchema: z.ZodType<Model> = z.object({\n" +
          '  kind: z.enum(["a", "b", "c"]),\n' +
          "  name: z.string(),\n" +
          "});\n",
      );
      process.chdir(linkPath);

      // outDir is given as an absolute path built from the symlink entry
      // point, not derived from process.cwd() (which Node always reports
      // fully resolved) - this is what a caller does when it stores a
      // directory path before any chdir happens.
      await runCLI(["src/schemas/schema.ts"], {
        outDir: join(linkPath, "out"),
        suffix: "Schema",
      });

      const output = readFileSync(join(realBase, "out/schema.types.ts"), "utf-8");
      expect(output).toContain('import("../src/shared/kind").Kind');
    } finally {
      process.chdir(originalCwd);
      rmSync(linkPath, { recursive: true, force: true });
      rmSync(realBase, { recursive: true, force: true });
    }
  });

  it("points the generated import at the declaring file's actual output when outPattern is used without outDir through a symlinked directory (#501)", async () => {
    let realBase: string | undefined;
    let linkPath: string | undefined;

    try {
      realBase = mkdtempSync(join(tmpdir(), "zinfer-real-"));
      linkPath = mkdtempSync(join(tmpdir(), "zinfer-link-"));
      rmSync(linkPath, { recursive: true, force: true });
      symlinkSync(realBase, linkPath, "junction");
      symlinkSync(
        resolve(import.meta.dirname, "../node_modules"),
        join(realBase, "node_modules"),
        "junction",
      );
      const source = resolve(import.meta.dirname, "fixtures/cross-file-recursive");
      mkdirSync(join(realBase, "schemas/node"), { recursive: true });
      mkdirSync(join(realBase, "schemas/tree"), { recursive: true });
      writeFileSync(
        join(realBase, "schemas/node/schema.ts"),
        readFileSync(join(source, "node-schema.ts"), "utf-8"),
      );
      writeFileSync(
        join(realBase, "schemas/tree/schema.ts"),
        readFileSync(join(source, "tree-schema.ts"), "utf-8").replace(
          './node-schema"',
          '../node/schema"',
        ),
      );

      // File arguments are absolute paths built from the symlink entry
      // point, not derived from process.cwd() (which Node always reports
      // fully resolved). No outDir: outPattern alone keeps each output next
      // to its own input file (FileResolver.resolveOutputPath uses
      // dirname(inputPath) as the output directory in this mode) - the
      // scenario buildImportSources()'s output-path comparison is meant to
      // handle correctly.
      await runCLI(
        [join(linkPath, "schemas/node/schema.ts"), join(linkPath, "schemas/tree/schema.ts")],
        {
          outPattern: "[dir].generated[ext]",
          suffix: "Schema",
          outputSuffix: "",
          mergeSame: true,
        },
      );

      const tree = readFileSync(join(realBase, "schemas/tree/tree.generated.ts"), "utf-8");
      // node-schema.ts's own output lands at schemas/node/node.generated.ts;
      // the import from tree's output must resolve there.
      expect(tree).toContain('from "../node/node.generated"');
      const importedPath = readFileSync(join(realBase, "schemas/node/node.generated.ts"), "utf-8");
      expect(importedPath).toContain("export type CrossFileNode");
    } finally {
      if (linkPath) rmSync(linkPath, { recursive: true, force: true });
      if (realBase) rmSync(realBase, { recursive: true, force: true });
    }
  });

  it("loads config from an explicit --config path, not just well-known filenames", async () => {
    workDir = mkdtempSync(join(tmpdir(), "zinfer-cli-runner-"));
    symlinkSync(
      resolve(import.meta.dirname, "../node_modules"),
      join(workDir, "node_modules"),
      "junction",
    );
    writeFileSync(
      join(workDir, "schema.ts"),
      'import { z } from "zod";\n\nexport const UserSchema = z.object({ id: z.string() });\n',
    );
    writeFileSync(
      join(workDir, "custom.config.mjs"),
      'export default { include: ["schema.ts"], suffix: "Schema" };\n',
    );
    process.chdir(workDir);

    await runCLI([], { config: "custom.config.mjs", outDir: workDir });

    const output = readFileSync(join(workDir, "schema.types.ts"), "utf-8");
    expect(output).toContain("export type UserInput");
  });

  it("excludes files matching the config's exclude patterns", async () => {
    workDir = mkdtempSync(join(tmpdir(), "zinfer-cli-runner-"));
    symlinkSync(
      resolve(import.meta.dirname, "../node_modules"),
      join(workDir, "node_modules"),
      "junction",
    );
    writeFileSync(
      join(workDir, "included.ts"),
      'import { z } from "zod";\n\nexport const IncludedSchema = z.object({ id: z.string() });\n',
    );
    writeFileSync(
      join(workDir, "excluded.ts"),
      'import { z } from "zod";\n\nexport const ExcludedSchema = z.object({ id: z.string() });\n',
    );
    process.chdir(workDir);

    await runCLI(["*.ts"], {
      outFile: join(workDir, "out.ts"),
      suffix: "Schema",
    });
    // Sanity check: without exclude, both schemas are picked up.
    const withoutExclude = readFileSync(join(workDir, "out.ts"), "utf-8");
    expect(withoutExclude).toContain("IncludedInput");
    expect(withoutExclude).toContain("ExcludedInput");

    writeFileSync(
      join(workDir, "zinfer.config.mjs"),
      'export default { include: ["*.ts"], exclude: ["excluded.ts"], suffix: "Schema" };\n',
    );

    await runCLI([], { outFile: join(workDir, "out2.ts") });

    const withExclude = readFileSync(join(workDir, "out2.ts"), "utf-8");
    expect(withExclude).toContain("IncludedInput");
    expect(withExclude).not.toContain("ExcludedInput");
  });

  describe("writing the output", () => {
    const PAST_SECONDS = 1_000_000_000;
    const FORMAT_CONFIG =
      'export default { include: ["schema.ts"], suffix: "Schema", format: (content) => content + "// formatted\\n" };\n';

    const setup = (schemaSource: string, config: string) => {
      workDir = mkdtempSync(join(tmpdir(), "zinfer-cli-runner-"));
      symlinkSync(
        resolve(import.meta.dirname, "../node_modules"),
        join(workDir, "node_modules"),
        "junction",
      );
      writeFileSync(join(workDir, "schema.ts"), schemaSource);
      writeFileSync(join(workDir, "zinfer.config.mjs"), config);
      process.chdir(workDir);
      return join(workDir, "schema.types.ts");
    };
    const schema = (field: string) =>
      `import { z } from "zod";\n\nexport const UserSchema = z.object({ ${field}: z.string() });\n`;

    it("writes the output the config's format function returns", async () => {
      const output = setup(schema("id"), FORMAT_CONFIG);

      await runCLI([], { outDir: workDir });

      expect(readFileSync(output, "utf-8")).toMatch(
        /export type UserInput[\s\S]*\/\/ formatted\n$/,
      );
    });

    it("leaves the mtime of a file whose formatted content is unchanged", async () => {
      const output = setup(schema("id"), FORMAT_CONFIG);
      await runCLI([], { outDir: workDir });
      utimesSync(output, PAST_SECONDS, PAST_SECONDS);

      await runCLI([], { outDir: workDir });

      expect(statSync(output).mtimeMs).toBe(PAST_SECONDS * 1000);
    });

    it("rewrites a file whose content changed", async () => {
      const output = setup(schema("id"), FORMAT_CONFIG);
      await runCLI([], { outDir: workDir });
      utimesSync(output, PAST_SECONDS, PAST_SECONDS);
      writeFileSync(join(workDir!, "schema.ts"), schema("name"));

      await runCLI([], { outDir: workDir });

      expect(readFileSync(output, "utf-8")).toContain("name: string");
      expect(statSync(output).mtimeMs).toBeGreaterThan(PAST_SECONDS * 1000);
    });

    it("names the output file when the format function throws", async () => {
      setup(
        schema("id"),
        'export default { include: ["schema.ts"], suffix: "Schema", format: () => { throw new SyntaxError("Unexpected token"); } };\n',
      );

      await expect(runCLI([], { outDir: workDir })).rejects.toThrow(
        /Failed to format ".*schema\.types\.ts": Unexpected token/,
      );
    });

    it.each([
      ["an empty string", "''"],
      ["undefined", "undefined"],
    ])("rejects a format function that returns %s", async (_label, returned) => {
      const output = setup(
        schema("id"),
        `export default { include: ["schema.ts"], suffix: "Schema", format: () => ${returned} };\n`,
      );

      await expect(runCLI([], { outDir: workDir })).rejects.toThrow(
        /Failed to format ".*schema\.types\.ts": .*non-empty string/,
      );
      expect(existsSync(output)).toBe(false);
    });

    it("formats the generated test file and leaves it untouched when unchanged", async () => {
      const output = setup(
        schema("id"),
        'export default { include: ["schema.ts"], suffix: "Schema", generateTests: true, format: (content) => content + "// formatted\\n" };\n',
      );
      const testFile = output.replace(/\.ts$/, ".test.ts");
      await runCLI([], { outDir: workDir });
      expect(readFileSync(testFile, "utf-8")).toMatch(/\/\/ formatted\n$/);
      utimesSync(testFile, PAST_SECONDS, PAST_SECONDS);

      await runCLI([], { outDir: workDir });

      expect(statSync(testFile).mtimeMs).toBe(PAST_SECONDS * 1000);
    });

    it("formats and skips an unchanged file in outFile mode and logs it as Unchanged", async () => {
      setup(schema("id"), FORMAT_CONFIG);
      const outFile = join(workDir!, "all.ts");
      await runCLI([], { outFile });
      expect(readFileSync(outFile, "utf-8")).toMatch(/\/\/ formatted\n$/);
      utimesSync(outFile, PAST_SECONDS, PAST_SECONDS);
      const log = vi.spyOn(console, "log").mockImplementation(() => {});

      try {
        await runCLI([], { outFile });
        expect(log).toHaveBeenCalledWith(expect.stringMatching(/^Unchanged: .*all\.ts/));
      } finally {
        log.mockRestore();
      }
      expect(statSync(outFile).mtimeMs).toBe(PAST_SECONDS * 1000);
    });

    it("prints the formatted content on --dry-run without writing", async () => {
      const output = setup(schema("id"), FORMAT_CONFIG);
      const log = vi.spyOn(console, "log").mockImplementation(() => {});

      try {
        await runCLI([], { outDir: workDir, dryRun: true });
        expect(log).toHaveBeenCalledWith(expect.stringMatching(/\/\/ formatted\n$/));
      } finally {
        log.mockRestore();
      }
      expect(existsSync(output)).toBe(false);
    });

    it.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
      "still writes a file that is writable but unreadable",
      async () => {
        const output = setup(schema("id"), FORMAT_CONFIG);
        writeFileSync(output, "stale\n");
        chmodSync(output, 0o200);

        await runCLI([], { outDir: workDir });

        chmodSync(output, 0o600);
        expect(readFileSync(output, "utf-8")).toContain("export type UserInput");
      },
    );

    it("rewrites a file whose bytes are invalid UTF-8 even when they decode to the new content", async () => {
      const output = setup(
        schema("id"),
        'export default { include: ["schema.ts"], suffix: "Schema", format: () => "a\\uFFFDb\\n" };\n',
      );
      writeFileSync(output, Buffer.from([0x61, 0xff, 0x62, 0x0a]));

      await runCLI([], { outDir: workDir });

      expect(readFileSync(output).equals(Buffer.from("a\uFFFDb\n", "utf-8"))).toBe(true);
    });

    it("leaves the mtime of an unchanged file when no format function is set", async () => {
      const output = setup(
        schema("id"),
        'export default { include: ["schema.ts"], suffix: "Schema" };\n',
      );
      await runCLI([], { outDir: workDir });
      utimesSync(output, PAST_SECONDS, PAST_SECONDS);

      await runCLI([], { outDir: workDir });

      expect(statSync(output).mtimeMs).toBe(PAST_SECONDS * 1000);
    });
  });

  it("propagates a load failure for an explicit --config path instead of silently continuing", async () => {
    workDir = mkdtempSync(join(tmpdir(), "zinfer-cli-runner-"));
    symlinkSync(
      resolve(import.meta.dirname, "../node_modules"),
      join(workDir, "node_modules"),
      "junction",
    );
    writeFileSync(join(workDir, "schema.ts"), 'import { z } from "zod";\n');
    writeFileSync(join(workDir, "bad.config.mjs"), 'throw new Error("boom");\n');
    process.chdir(workDir);

    await expect(runCLI([], { config: "bad.config.mjs", outDir: workDir })).rejects.toThrow("boom");
  });

  it("rejects --generate-tests combined with --declaration", async () => {
    workDir = mkdtempSync(join(tmpdir(), "zinfer-cli-runner-"));
    symlinkSync(
      resolve(import.meta.dirname, "../node_modules"),
      join(workDir, "node_modules"),
      "junction",
    );
    writeFileSync(
      join(workDir, "schema.ts"),
      'import { z } from "zod";\n\nexport const UserSchema = z.object({ id: z.string() });\n',
    );
    process.chdir(workDir);

    await expect(
      runCLI(["schema.ts"], { outDir: workDir, declaration: true, generateTests: true }),
    ).rejects.toThrow("--declaration");
  });

  it("generates a companion test that actually type-checks for --generate-tests with --brand-strategy local-symbol", async () => {
    // realpath'd immediately: the companion-test import path (unlike the main
    // generated types file's, which goes through relativizeImportPaths) isn't
    // normalized against the macOS /tmp -> /private/tmp symlink, so a raw
    // tmpdir() path here can produce a spurious "Cannot find module" below -
    // a pre-existing gap unrelated to brandStrategy, sidestepped rather than
    // fixed here.
    workDir = realpathSync(mkdtempSync(join(tmpdir(), "zinfer-cli-runner-")));
    symlinkSync(
      resolve(import.meta.dirname, "../node_modules"),
      join(workDir, "node_modules"),
      "junction",
    );
    // Exercises a root-level primitive brand and a whole-object brand
    // combined with a brand nested inside an array field - the shapes
    // __ZinferCanonBrand has to walk correctly. A recursive (self-referential)
    // branded schema is covered separately below.
    writeFileSync(
      join(workDir, "schema.ts"),
      `import { z } from "zod";

export const UserIdSchema = z.string().brand<"UserId">();

export const WrapperSchema = z
  .object({ tags: z.array(z.string().brand<"Tag">()) })
  .brand<"Wrapper">();
`,
    );
    process.chdir(workDir);

    await runCLI(["schema.ts"], {
      outDir: workDir,
      generateTests: true,
      brandStrategy: "local-symbol",
    });

    const testContent = readFileSync(join(workDir, "schema.types.test.ts"), "utf-8");
    expect(testContent).toContain("__ZinferCanonBrand");
    expect(testContent).toContain("__ZinferZodBrandKey");

    execFileSync(execPath, [nativeTscPath, "--noEmit", "schema.types.test.ts"], {
      cwd: workDir,
      stdio: "pipe",
      encoding: "utf-8",
    });

    // Non-vacuousness check: the canonicalizing assertion above must still
    // be capable of failing. Corrupt one brand's tag in the already-verified
    // generated output and confirm the same companion test now fails to
    // type-check - proof the comparison isn't silently accepting anything.
    const typesContent = readFileSync(join(workDir, "schema.types.ts"), "utf-8");
    writeFileSync(join(workDir, "schema.types.ts"), typesContent.replace('"UserId"', '"WrongTag"'));

    expect(() =>
      execFileSync(execPath, [nativeTscPath, "--noEmit", "schema.types.test.ts"], {
        cwd: workDir,
        stdio: "pipe",
        encoding: "utf-8",
      }),
    ).toThrow();
  });

  it("type-checks a companion test for a brand nested inside a recursive (self-referential) schema", async () => {
    workDir = realpathSync(mkdtempSync(join(tmpdir(), "zinfer-cli-runner-")));
    symlinkSync(
      resolve(import.meta.dirname, "../node_modules"),
      join(workDir, "node_modules"),
      "junction",
    );
    writeFileSync(
      join(workDir, "schema.ts"),
      `import { z } from "zod";

export const TreeNodeSchema = z.object({
  value: z.string().brand<"NodeId">(),
  get children() {
    return z.array(TreeNodeSchema).optional();
  },
});
`,
    );
    process.chdir(workDir);

    await runCLI(["schema.ts"], {
      outDir: workDir,
      generateTests: true,
      brandStrategy: "local-symbol",
    });

    execFileSync(execPath, [nativeTscPath, "--noEmit", "schema.types.test.ts"], {
      cwd: workDir,
      stdio: "pipe",
      encoding: "utf-8",
    });
  });

  it("type-checks a companion test combining two branded source files via --outFile local-symbol", async () => {
    // Two source files' branded schemas land in one combined types file, so
    // the companion test imports __brand from that one module twice, each
    // under a different file-scoped alias - confirm that compiles.
    workDir = realpathSync(mkdtempSync(join(tmpdir(), "zinfer-cli-runner-")));
    symlinkSync(
      resolve(import.meta.dirname, "../node_modules"),
      join(workDir, "node_modules"),
      "junction",
    );
    writeFileSync(
      join(workDir, "a.ts"),
      'import { z } from "zod";\n\nexport const AIdSchema = z.string().brand<"AId">();\n',
    );
    writeFileSync(
      join(workDir, "b.ts"),
      'import { z } from "zod";\n\nexport const BIdSchema = z.string().brand<"BId">();\n',
    );
    process.chdir(workDir);

    await runCLI(["a.ts", "b.ts"], {
      outFile: join(workDir, "all.ts"),
      generateTests: true,
      brandStrategy: "local-symbol",
    });

    execFileSync(execPath, [nativeTscPath, "--noEmit", "all.test.ts"], {
      cwd: workDir,
      stdio: "pipe",
      encoding: "utf-8",
    });
  });

  it("type-checks a companion test for a brand on an object containing a tuple field, and still catches a positional (not just element-type) mismatch", async () => {
    // Collapsing a tuple to a same-element-type array during canonicalization
    // would hide a positional swap: [string, number] vs [number, string]
    // canonicalize to the same (string | number)[] either way. This schema
    // keeps the tuple nested inside the branded object (rather than branding
    // the tuple itself), since a directly branded tuple hits a separate,
    // pre-existing bug where zinfer's own normalization expands a tuple's
    // full Array.prototype interface once a symbol key is present at that
    // level - unrelated to brandStrategy, out of scope here.
    workDir = realpathSync(mkdtempSync(join(tmpdir(), "zinfer-cli-runner-")));
    symlinkSync(
      resolve(import.meta.dirname, "../node_modules"),
      join(workDir, "node_modules"),
      "junction",
    );
    writeFileSync(
      join(workDir, "schema.ts"),
      `import { z } from "zod";

export const CoordWrapperSchema = z
  .object({ coord: z.tuple([z.string(), z.number()]) })
  .brand<"Wrapper">();
`,
    );
    process.chdir(workDir);

    await runCLI(["schema.ts"], {
      outDir: workDir,
      generateTests: true,
      brandStrategy: "local-symbol",
    });

    execFileSync(execPath, [nativeTscPath, "--noEmit", "schema.types.test.ts"], {
      cwd: workDir,
      stdio: "pipe",
      encoding: "utf-8",
    });

    // Non-vacuousness check: swap the tuple's element order in the
    // already-verified generated output and confirm the companion test now
    // fails to type-check - proof the comparison verifies tuple positions,
    // not just the set of element types.
    const typesContent = readFileSync(join(workDir, "schema.types.ts"), "utf-8");
    writeFileSync(
      join(workDir, "schema.types.ts"),
      typesContent.replace("coord: [string, number];", "coord: [number, string];"),
    );

    expect(() =>
      execFileSync(execPath, [nativeTscPath, "--noEmit", "schema.types.test.ts"], {
        cwd: workDir,
        stdio: "pipe",
        encoding: "utf-8",
      }),
    ).toThrow();
  });

  it("rejects a brandStrategy value that isn't zod-import or local-symbol (e.g. set via a config file)", async () => {
    workDir = mkdtempSync(join(tmpdir(), "zinfer-cli-runner-"));
    symlinkSync(
      resolve(import.meta.dirname, "../node_modules"),
      join(workDir, "node_modules"),
      "junction",
    );
    writeFileSync(
      join(workDir, "schema.ts"),
      'import { z } from "zod";\n\nexport const UserSchema = z.object({ id: z.string() });\n',
    );
    writeFileSync(
      join(workDir, "zinfer.config.mjs"),
      'export default { include: ["schema.ts"], outDir: ".", brandStrategy: "loclasymbol" };\n',
    );
    process.chdir(workDir);

    await expect(runCLI([], {})).rejects.toThrow("--brand-strategy");
  });

  it("rejects an inlineTypeReferences value that isn't project or all (e.g. set via a config file)", async () => {
    workDir = mkdtempSync(join(tmpdir(), "zinfer-cli-runner-"));
    symlinkSync(
      resolve(import.meta.dirname, "../node_modules"),
      join(workDir, "node_modules"),
      "junction",
    );
    writeFileSync(
      join(workDir, "schema.ts"),
      'import { z } from "zod";\n\nexport const UserSchema = z.object({ id: z.string() });\n',
    );
    writeFileSync(
      join(workDir, "zinfer.config.mjs"),
      'export default { include: ["schema.ts"], outDir: ".", inlineTypeReferences: "everything" };\n',
    );
    process.chdir(workDir);

    await expect(runCLI([], {})).rejects.toThrow("--inline-type-references");
  });

  it("emits a self-contained unique symbol marker instead of importing zod when --brand-strategy local-symbol is set", async () => {
    workDir = mkdtempSync(join(tmpdir(), "zinfer-cli-runner-"));
    symlinkSync(
      resolve(import.meta.dirname, "../node_modules"),
      join(workDir, "node_modules"),
      "junction",
    );
    writeFileSync(
      join(workDir, "schema.ts"),
      'import { z } from "zod";\n\nexport const UserIdSchema = z.string().brand<"UserId">();\n',
    );
    process.chdir(workDir);

    await runCLI(["schema.ts"], {
      outDir: workDir,
      suffix: "Schema",
      brandStrategy: "local-symbol",
    });

    const output = readFileSync(join(workDir, "schema.types.ts"), "utf-8");
    expect(output).not.toContain("zod");
    expect(output).toContain("export declare const __brand: unique symbol;");
    expect(output).toContain('string & { readonly [__brand]: "UserId" }');
  });

  it("honors brandStrategy set via a config file", async () => {
    workDir = mkdtempSync(join(tmpdir(), "zinfer-cli-runner-"));
    symlinkSync(
      resolve(import.meta.dirname, "../node_modules"),
      join(workDir, "node_modules"),
      "junction",
    );
    writeFileSync(
      join(workDir, "schema.ts"),
      'import { z } from "zod";\n\nexport const UserIdSchema = z.string().brand<"UserId">();\n',
    );
    writeFileSync(
      join(workDir, "zinfer.config.mjs"),
      'export default { include: ["schema.ts"], outDir: ".", brandStrategy: "local-symbol" };\n',
    );
    process.chdir(workDir);

    await runCLI([], {});

    const output = readFileSync(join(workDir, "schema.types.ts"), "utf-8");
    expect(output).not.toContain("zod");
    expect(output).toContain("export declare const __brand: unique symbol;");
  });

  /**
   * Writes a schema whose type annotation references a type declared in a
   * *different* directory than the schema itself. TypeScript's type printer
   * keeps that reference as `import("../shared/kind").Kind` - a specifier
   * relative to the schema file, which does not resolve from the output
   * directory unless zinfer rebases it.
   */
  function writeCrossDirectorySchema(dir: string): void {
    mkdirSync(join(dir, "src/shared"), { recursive: true });
    mkdirSync(join(dir, "src/schemas"), { recursive: true });
    writeFileSync(join(dir, "src/shared/kind.ts"), 'export type Kind = "a" | "b" | "c";\n');
    writeFileSync(
      join(dir, "src/shared/model.ts"),
      'import type { Kind } from "./kind";\n\nexport type Model = { kind: Kind; name: string };\n',
    );
    writeFileSync(
      join(dir, "src/schemas/schema.ts"),
      'import { z } from "zod";\n' +
        'import type { Model } from "../shared/model";\n\n' +
        "export const ModelSchema: z.ZodType<Model> = z.object({\n" +
        '  kind: z.enum(["a", "b", "c"]),\n' +
        "  name: z.string(),\n" +
        "});\n",
    );
  }

  it("rebases source-relative import() paths onto the output directory (outDir)", async () => {
    workDir = mkdtempSync(join(tmpdir(), "zinfer-cli-runner-"));
    symlinkSync(
      resolve(import.meta.dirname, "../node_modules"),
      join(workDir, "node_modules"),
      "junction",
    );
    writeCrossDirectorySchema(workDir);
    process.chdir(workDir);

    await runCLI(["src/schemas/schema.ts"], { outDir: join(workDir, "out"), suffix: "Schema" });

    const output = readFileSync(join(workDir, "out/schema.types.ts"), "utf-8");
    // "../shared/kind" resolves from src/schemas/, not from out/.
    expect(output).not.toContain('import("../shared/kind")');
    expect(output).toContain('import("../src/shared/kind").Kind');
  });

  it("rebases source-relative import() paths onto the output file (outFile)", async () => {
    workDir = mkdtempSync(join(tmpdir(), "zinfer-cli-runner-"));
    symlinkSync(
      resolve(import.meta.dirname, "../node_modules"),
      join(workDir, "node_modules"),
      "junction",
    );
    writeCrossDirectorySchema(workDir);
    process.chdir(workDir);

    await runCLI(["src/schemas/schema.ts"], {
      outFile: join(workDir, "out/types.generated.ts"),
      suffix: "Schema",
    });

    const output = readFileSync(join(workDir, "out/types.generated.ts"), "utf-8");
    expect(output).not.toContain('import("../shared/kind")');
    expect(output).toContain('import("../src/shared/kind").Kind');
  });

  describe("recursive schemas across output files", () => {
    /**
     * Copies the cross-file recursive fixtures into the work directory, each in
     * its own subdirectory so the generated names come from `[dir]`.
     */
    function copyCrossFileFixtures(dir: string) {
      const source = resolve(import.meta.dirname, "fixtures/cross-file-recursive");
      mkdirSync(join(dir, "schemas/node"), { recursive: true });
      mkdirSync(join(dir, "schemas/tree"), { recursive: true });
      writeFileSync(
        join(dir, "schemas/node/schema.ts"),
        readFileSync(join(source, "node-schema.ts"), "utf-8"),
      );
      writeFileSync(
        join(dir, "schemas/tree/schema.ts"),
        readFileSync(join(source, "tree-schema.ts"), "utf-8").replace(
          './node-schema"',
          '../node/schema"',
        ),
      );
    }

    /**
     * Creates a work directory with the fixtures in place, and enters it.
     */
    function setUpCrossFileWorkDir(): string {
      const dir = mkdtempSync(join(tmpdir(), "zinfer-cli-runner-"));
      symlinkSync(
        resolve(import.meta.dirname, "../node_modules"),
        join(dir, "node_modules"),
        "junction",
      );
      copyCrossFileFixtures(dir);
      process.chdir(dir);
      return dir;
    }

    it("imports a recursive schema from the file that generates it", async () => {
      workDir = setUpCrossFileWorkDir();

      await runCLI(["schemas/**/schema.ts"], {
        outDir: "types",
        outPattern: "[dir].generated[ext]",
        suffix: "Schema",
        outputSuffix: "",
        mergeSame: true,
        withDescriptions: true,
      });

      const node = readFileSync(join(workDir, "types/node.generated.ts"), "utf-8");
      // The recursion points straight at the type, with no inlined copy in
      // between - and every level keeps its description.
      expect(node).toContain(
        [
          "export type CrossFileNode = {",
          "  /** The node name */",
          "  name: string;",
          "  children: {",
          "    [x: string]: CrossFileNode;",
          "  };",
          "};",
        ].join("\n"),
      );
      expect(node).toContain("export type CrossFileNodeInput = CrossFileNode;");

      const tree = readFileSync(join(workDir, "types/tree.generated.ts"), "utf-8");
      expect(tree).toContain('import type { CrossFileNode } from "./node.generated";');
      expect(tree).toContain(
        [
          "export type CrossFileTree = {",
          "  /** Root node */",
          "  root: CrossFileNode;",
          "  index: {",
          "    [x: string]: CrossFileNode;",
          "  };",
          "};",
        ].join("\n"),
      );
      expect(tree).not.toContain("any");
    });

    it("declares both directions when a recursive schema's input and output differ", async () => {
      workDir = setUpCrossFileWorkDir();

      await runCLI(["schemas/**/schema.ts"], {
        outDir: "types",
        outPattern: "[dir].generated[ext]",
        suffix: "Schema",
      });

      const tree = readFileSync(join(workDir, "types/tree.generated.ts"), "utf-8");
      expect(tree).toContain(
        'import type { CrossFileNodeInput, CrossFileNodeOutput } from "./node.generated";',
      );
      expect(tree).toContain("root: CrossFileNodeInput;");
      expect(tree).toContain("root: CrossFileNodeOutput;");
    });

    it("inlines instead of importing when two inputs share one output path", async () => {
      workDir = setUpCrossFileWorkDir();
      // Both schema files now land in the same directory, so `[dir]` maps them
      // onto one output path and the second write replaces the first. A
      // declaration that may not survive must not be referenced by name.
      mkdirSync(join(workDir, "flat"), { recursive: true });
      writeFileSync(
        join(workDir, "flat/node.ts"),
        readFileSync(join(workDir, "schemas/node/schema.ts"), "utf-8"),
      );
      writeFileSync(
        join(workDir, "flat/tree.ts"),
        readFileSync(join(workDir, "schemas/tree/schema.ts"), "utf-8").replace(
          '../node/schema"',
          './node"',
        ),
      );

      await runCLI(["flat/*.ts"], {
        outDir: "types",
        outPattern: "[dir].generated[ext]",
        suffix: "Schema",
      });

      const generated = readFileSync(join(workDir, "types/flat.generated.ts"), "utf-8");
      expect(generated).not.toContain("import type {");
      // The recursion point still keeps the shape the getter describes.
      expect(generated).toContain("[x: string]: any;");
    });

    it("keeps a single output file self-contained, with no import to itself", async () => {
      workDir = setUpCrossFileWorkDir();

      await runCLI(["schemas/**/schema.ts"], { outFile: "types/all.ts", suffix: "Schema" });

      const generated = readFileSync(join(workDir, "types/all.ts"), "utf-8");
      expect(generated).not.toContain("import type {");
      expect(generated).toContain("export type CrossFileNodeInput = {");
      expect(generated).toContain("root: CrossFileNodeInput;");
    });

    it("still declares a schema another file imports when mergeSame collapses it", async () => {
      workDir = setUpCrossFileWorkDir();

      await runCLI(["schemas/**/schema.ts"], {
        outFile: "types/all.ts",
        suffix: "Schema",
        outputSuffix: "",
        mergeSame: true,
      });

      const generated = readFileSync(join(workDir, "types/all.ts"), "utf-8");
      // The schema appears twice in the results - once declared here, once as
      // the copy the importing file carries - and the declaration must survive.
      expect(generated).toContain("export type CrossFileNode = {");
      expect(generated).toContain("export type CrossFileNodeInput = CrossFileNode;");
      expect(generated).toContain("root: CrossFileNode;");
    });

    it("keeps referencing by name when --schemas includes the referenced schema", async () => {
      workDir = setUpCrossFileWorkDir();

      // A `--schemas` filter must not disable cross-file referencing outright
      // - only for a schema it excludes, whose own declaration wouldn't be
      // generated either. Both schemas here are included, so referencing must
      // work exactly as without the filter.
      await runCLI(["schemas/**/schema.ts"], {
        outDir: "types",
        outPattern: "[dir].generated[ext]",
        suffix: "Schema",
        schemas: "CrossFileNodeSchema,CrossFileTreeSchema",
      });

      const tree = readFileSync(join(workDir, "types/tree.generated.ts"), "utf-8");
      expect(tree).toContain("import type { CrossFileNodeInput, CrossFileNodeOutput }");
      expect(tree).toContain("root: CrossFileNodeInput;");
      expect(tree).not.toContain("any");
    });

    it("references an aliased cross-file import by the declaring file's own export name", async () => {
      workDir = setUpCrossFileWorkDir();
      // Re-import the same recursive schema under a local alias - the
      // declaring file has no generated type named after that alias, only
      // after its own export, which is what referencing it must use instead.
      writeFileSync(
        join(workDir, "schemas/tree/schema.ts"),
        readFileSync(
          resolve(import.meta.dirname, "fixtures/cross-file-recursive/aliased-tree-schema.ts"),
          "utf-8",
        ).replace('./node-schema"', '../node/schema"'),
      );

      await runCLI(["schemas/**/schema.ts"], {
        outDir: "types",
        outPattern: "[dir].generated[ext]",
        suffix: "Schema",
      });

      const tree = readFileSync(join(workDir, "types/tree.generated.ts"), "utf-8");
      expect(tree).toContain(
        'import type { CrossFileNodeInput, CrossFileNodeOutput } from "./node.generated";',
      );
      expect(tree).toContain("root: CrossFileNodeInput;");
      expect(tree).toContain("list: CrossFileNodeInput[];");
      expect(tree).not.toContain("RenamedNodeSchema");
      expect(tree).not.toContain("any");
    });

    it("prints bare names for same-file siblings reached through a re-run's own explicit z.ZodType<T> annotation (#519)", async () => {
      // A schema promoted to a real generation target is commonly typed
      // z.ZodType<T> against a type imported from the file zinfer itself
      // last generated - the standard way to type a recursive Zod schema
      // without an inline circular type. On a re-run, that imported type's
      // own fields (metadata, relation) name two *other* schemas the same
      // source file also declares - both landing in this very output file -
      // so referencing them by import() is both unnecessary and wrong: the
      // printer only reaches for import() because Metadata/Relation (the
      // unified names the prior run's file declares) aren't visible from
      // schema.ts, not because they truly live elsewhere.
      workDir = mkdtempSync(join(tmpdir(), "zinfer-cli-runner-"));
      symlinkSync(
        resolve(import.meta.dirname, "../node_modules"),
        join(workDir, "node_modules"),
        "junction",
      );
      mkdirSync(join(workDir, "src"), { recursive: true });
      mkdirSync(join(workDir, "types"), { recursive: true });

      // The prior run's output - what schema.ts's explicit annotation imports.
      writeFileSync(
        join(workDir, "types/src.generated.ts"),
        [
          "export type Metadata = { label: string };",
          "export type MetadataInput = Metadata;",
          "export type MetadataOutput = Metadata;",
          "export type Relation = { table: string };",
          "export type RelationInput = Relation;",
          "export type RelationOutput = Relation;",
          "export type NodeOutput = {",
          "  metadata: Metadata;",
          "  relation?: Relation;",
          "  children?: Record<string, NodeOutput>;",
          "};",
          "export type NodeOutputInput = NodeOutput;",
          "export type NodeOutputOutput = NodeOutput;",
          "",
        ].join("\n"),
      );

      writeFileSync(
        join(workDir, "src/schema.ts"),
        [
          'import { z } from "zod";',
          'import type { NodeOutput } from "../types/src.generated";',
          "",
          "export const MetadataSchema = z.strictObject({ label: z.string() });",
          "export const RelationSchema = z.strictObject({ table: z.string() });",
          "",
          "export const NodeSchema: z.ZodType<NodeOutput> = z.lazy(() =>",
          "  z.object({",
          "    metadata: MetadataSchema,",
          "    relation: RelationSchema.optional(),",
          "    children: z.record(z.string(), NodeSchema).optional(),",
          "  }),",
          ");",
          "",
        ].join("\n"),
      );
      process.chdir(workDir);

      await runCLI(["src/schema.ts"], {
        outDir: "types",
        outPattern: "[dir].generated[ext]",
        suffix: "Schema",
        map: "NodeSchema:NodeOutput",
        mergeSame: true,
      });

      const generated = readFileSync(join(workDir, "types/src.generated.ts"), "utf-8");
      expect(generated).toContain("metadata: Metadata;");
      expect(generated).toContain("relation?: Relation;");
      expect(generated).not.toContain("import(");
    });
  });

  describe("--outFile with a schema one file declares and another imports", () => {
    /**
     * Writes a schema file and a second file importing it, and enters the work
     * directory. The imported schema shows up twice in a single output file's
     * results: once as its own declaration, once as the importing file's copy.
     * The declaring file is named so that it is processed first, putting its
     * own (exported) entry ahead of the importing file's copy.
     */
    function setUpSharedSchemaWorkDir(): string {
      const dir = mkdtempSync(join(tmpdir(), "zinfer-cli-runner-"));
      symlinkSync(
        resolve(import.meta.dirname, "../node_modules"),
        join(dir, "node_modules"),
        "junction",
      );
      mkdirSync(join(dir, "schemas"), { recursive: true });
      writeFileSync(
        join(dir, "schemas/a-leaf.ts"),
        'import { z } from "zod";\n\nexport const LeafSchema = z.object({ id: z.string() });\n',
      );
      writeFileSync(
        join(dir, "schemas/b-branch.ts"),
        'import { z } from "zod";\nimport { LeafSchema } from "./a-leaf";\n\n' +
          "export const BranchSchema = z.object({ leaf: LeafSchema });\n",
      );
      process.chdir(dir);
      return dir;
    }

    it("keeps the declaration with mergeSame enabled", async () => {
      workDir = setUpSharedSchemaWorkDir();

      await runCLI(["schemas/*.ts"], {
        outFile: "types/all.ts",
        suffix: "Schema",
        outputSuffix: "",
        mergeSame: true,
      });

      const generated = readFileSync(join(workDir, "types/all.ts"), "utf-8");
      expect(generated).toContain("export type Leaf = {");
      expect(generated).toContain("export type LeafInput = Leaf;");
    });

    it("keeps the declaration with mergeSame disabled", async () => {
      workDir = setUpSharedSchemaWorkDir();

      await runCLI(["schemas/*.ts"], { outFile: "types/all.ts", suffix: "Schema" });

      const generated = readFileSync(join(workDir, "types/all.ts"), "utf-8");
      expect(generated).toContain("export type LeafInput = {");
      expect(generated).toContain("export type LeafOutput = {");
    });
  });

  it("does not write a companion test file when a schema file has no exported schemas", async () => {
    workDir = mkdtempSync(join(tmpdir(), "zinfer-cli-runner-"));
    symlinkSync(
      resolve(import.meta.dirname, "../node_modules"),
      join(workDir, "node_modules"),
      "junction",
    );
    writeFileSync(
      join(workDir, "schema.ts"),
      'import { z } from "zod";\n\nconst InternalSchema = z.object({ id: z.string() });\n',
    );
    process.chdir(workDir);

    await runCLI(["schema.ts"], { outDir: workDir, suffix: "Schema", generateTests: true });

    expect(() => readFileSync(join(workDir, "schema.test.ts"), "utf-8")).toThrow();
  });
});
