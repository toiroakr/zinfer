import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { Readable } from "node:stream";
import { dirname, join } from "pathe";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CLIOptionsBase, CliBindings } from "../src/cli-runner.js";
import type { InferConfig } from "../src/config-loader.js";
import { createContentMapperHandlers } from "../src/content-mapper/handlers.js";
import { mapperConfig, optionDiagnostics } from "../src/content-mapper/options.js";
import { addImportExtensions } from "../src/content-mapper/project.js";
import { serveJsonRpc } from "../src/content-mapper/rpc.js";

let dir: string;
beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), "mapper-test-")));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function write(path: string, content: string): string {
  const file = join(dir, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
  return file;
}

describe("mapper options", () => {
  it("reports unknown and mistyped options at their path", () => {
    expect(
      optionDiagnostics({
        include: "src",
        mergeSame: "yes",
        outDir: "x",
        map: { A: 1 },
        suffix: "Schema",
      }).map(({ path }) => path),
    ).toEqual([["include"], ["mergeSame"], ["outDir"], ["map"]]);
  });

  it("overrides the config file and drops output fields", () => {
    const fileConfig: InferConfig = { include: ["a"], outDir: "o", suffix: "S", mergeSame: true };
    expect(mapperConfig(fileConfig, { suffix: "Schema" })).toEqual({
      include: ["a"],
      suffix: "Schema",
      mergeSame: true,
    });
  });
});

describe("addImportExtensions", () => {
  it("adds the runtime extension of the file an absolute reference names", () => {
    write("a.ts", "");
    write("b.mts", "");
    write("c.d.ts", "");
    expect(
      addImportExtensions(
        `import("${dir}/a").A | import("${dir}/b").B | import("${dir}/c").C | import("zod").D`,
      ),
    ).toBe(
      `import("${dir}/a.js").A | import("${dir}/b.mjs").B | import("${dir}/c.js").C | import("zod").D`,
    );
  });
});

describe("serveJsonRpc", () => {
  it("answers framed requests split across chunks, in order", async () => {
    const frame = (message: object) => {
      const body = JSON.stringify(message);
      return `Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`;
    };
    const input = Buffer.from(
      frame({ id: 1, method: "echo", params: "é" }) +
        frame({ method: "echo", params: "notification" }) +
        frame({ id: 2, method: "fail" }) +
        frame({ id: 3, method: "toString" }),
    );
    const chunks = Array.from({ length: Math.ceil(input.length / 7) }, (_, i) =>
      input.subarray(i * 7, (i + 1) * 7),
    );
    const responses: unknown[] = [];
    await serveJsonRpc(
      {
        echo: async (params) => params,
        fail: () => {
          throw new Error("broken");
        },
      },
      Readable.from(chunks),
      (chunk) => responses.push(JSON.parse(chunk.toString().split("\r\n\r\n")[1])),
    );
    expect(responses).toEqual([
      { jsonrpc: "2.0", id: 1, result: "é" },
      { jsonrpc: "2.0", id: 2, error: { code: -32603, message: "broken" } },
      { jsonrpc: "2.0", id: 3, error: { code: -32601, message: "Unknown method: toString" } },
    ]);
  });
});

describe("content mapper handlers", () => {
  /** Reads `export const X = "type"` as a schema named X. */
  const bindings = {
    toolName: "infer",
    errorMessages: { toolName: "infer", schemaLibraryName: "Test", schemaSyntaxExample: "" },
    createExtractor: () => ({
      extractAll: (file: string) =>
        [...readFileSync(file, "utf8").matchAll(/export const (\S+) = "(.*?)"/g)].map(
          ([, schemaName, type]) => ({ schemaName, input: type, output: type, isExported: true }),
        ),
    }),
    mergeCliExtra: () => {},
    validateExtra: () => {},
    generateDeclarationFileContent: (results: { schemaName: string; output: string }[]) =>
      results.map(({ schemaName, output }) => `export type ${schemaName} = ${output};`).join("\n"),
    relativizeImportPaths: (content: string) => content,
  } as unknown as CliBindings<InferConfig, CLIOptionsBase>;

  interface Opened {
    configIdentity: string;
    watchedFiles: string[];
  }
  interface Transformed {
    text: string;
    diagnostics: { messageText: string }[];
    mappings: number[][];
  }

  const closers: (() => void)[] = [];
  afterEach(() => {
    for (const close of closers.splice(0)) close();
  });

  function setup(tsconfigPath = "tsconfig.json", encodings = ["utf-8", "utf-16"]) {
    const signal = { file: "/signal", request: vi.fn() };
    const handlers = createContentMapperHandlers(bindings, signal);
    handlers.initialize({ positionEncodings: encodings });
    closers.push(() => handlers.closeProject({ projectHandle: "p" }));
    const tsconfig = write(tsconfigPath, "{}");
    return {
      signal,
      open: async (options: Record<string, unknown> = { include: ["src/**/*.ts"] }) =>
        (await handlers.openProject({
          configFileName: tsconfig,
          projectHandle: "p",
          options,
          compilerOptions: { strict: true },
        })) as Opened,
      transform: async (content = "") =>
        (await handlers.transform({
          fileName: join(dir, "node_modules/infer/types.infer"),
          content,
          projectHandle: "p",
        })) as Transformed,
    };
  }

  it("watches the modules a schema depends on and changes identity with them", async () => {
    const user = write(
      "src/user.ts",
      `import { role } from "../lib/role"; export const user = role;`,
    );
    const role = write("lib/role.ts", `export const role = 1;`);
    const { open } = setup();
    const first = await open();
    expect(first.watchedFiles).toEqual(expect.arrayContaining([user, role, "/signal"]));
    expect((await open()).configIdentity).toBe(first.configIdentity);
    write("lib/role.ts", `export const role = 2;`);
    expect((await open()).configIdentity).not.toBe(first.configIdentity);
  });

  it("covers a dependency package's content without watching it", async () => {
    write("src/a.ts", `export { x } from "dep";`);
    write("node_modules/dep/package.json", `{"name":"dep","types":"./index.d.ts"}`);
    const dep = write("node_modules/dep/index.d.ts", `export const x: 1;`);
    const { open } = setup();
    const first = await open();
    expect(first.watchedFiles).not.toContain(dep);
    write("node_modules/dep/index.d.ts", `export const x: 2;`);
    expect((await open()).configIdentity).not.toBe(first.configIdentity);
  });

  it("finds the types of every included file, relative to the config file that names them", async () => {
    write("src/a.ts", `export const A = "string";`);
    write("src/b.ts", `export const B = "number";`);
    write("src/c.ts", `export const C = "never";`);
    write(
      "src/infer.config.mjs",
      `export default { include: ["*.ts"], exclude: ["c.ts"], outDir: "out" };`,
    );
    const { open, transform } = setup();
    await open({ config: "src/infer.config.mjs" });
    expect((await transform()).text).toBe("export type A = string;\nexport type B = number;");
  });

  it("reads the package's configuration for a tsconfig in a subdirectory, and no further", async () => {
    write("infer.config.mjs", `export default { include: ["outer.ts"] };`);
    write("package.json", `{ "infer": { "include": ["src/*.ts"] } }`);
    write("src/a.ts", `export const A = "string";`);
    write("app/package.json", `{ "infer": { "include": ["schemas/*.ts"] } }`);
    write("app/schemas/b.ts", `export const B = "number";`);
    const { open, transform } = setup("app/config/tsconfig.json");
    expect((await open({})).watchedFiles).toContain(join(dir, "app/package.json"));
    expect((await transform()).text).toBe("export type B = number;");
    write("app/package.json", "{}");
    await open({});
    expect((await transform()).diagnostics[0].messageText).toContain(`set "include"`);
  });

  it("accepts a schema reached twice and rejects two schemas of one name", async () => {
    write("src/a.ts", `export const A = "string";`);
    write("src/b.ts", `export const A = "string";`);
    const { open, transform } = setup();
    await open();
    expect((await transform()).text).toBe("export type A = string;");
    write("src/b.ts", `export const A = "number";`);
    await open();
    expect((await transform()).diagnostics[0].messageText).toContain(
      `src/a.ts and src/b.ts both export a schema named "A"`,
    );
  });

  it("asks to be reopened for a schema file created later, also in a new directory", async () => {
    write("src/a.ts", `export const A = "string";`);
    const { open, signal } = setup();
    await open();
    // Past the first look, which starts the watching.
    await new Promise((done) => setTimeout(done, 1000));
    expect(signal.request).not.toHaveBeenCalled();
    mkdirSync(join(dir, "src/deep"));
    await new Promise((done) => setTimeout(done, 1000));
    write("src/deep/b.ts", `export const B = "string";`);
    await vi.waitFor(() => expect(signal.request).toHaveBeenCalled(), 5000);
  });

  it("maps the whole module in the encoding TypeScript accepts", async () => {
    write("src/a.ts", `export const é = "string";`);
    for (const [encodings, extra] of [
      [["utf-8", "utf-16"], 0],
      [["utf-8"], 1],
    ] as const) {
      const { open, transform } = setup("tsconfig.json", [...encodings]);
      await open();
      const { text, mappings } = await transform("// é");
      expect(text).toBe("export type é = string;");
      expect(mappings).toEqual([[0, text.length + extra, 0, 4 + extra, 1, 24]]);
    }
  });

  it.each([
    [{}, `set "include"`],
    [{ config: "./missing.mjs" }, "Config file not found"],
    [{ include: ["none/*.ts"] }, "No exported Test schemas found in none/*.ts"],
  ])("explains why there are no types for options %j", async (options, message) => {
    const { open, transform } = setup();
    const opened = await open(options);
    expect(opened.configIdentity).not.toBe("");
    expect(opened.watchedFiles).toContain(
      join(dir, "config" in options ? "missing.mjs" : "infer.config.ts"),
    );
    const { text, diagnostics } = await transform();
    expect(text).toBe("export {};\n");
    expect(diagnostics[0].messageText).toContain(message);
  });

  it("reads a config file again after it changed", async () => {
    write("infer.config.mjs", `export default { include: ["*.ts"], suffix: "A" };`);
    const { open } = setup();
    const first = await open({});
    await new Promise((done) => setTimeout(done, 20));
    write("infer.config.mjs", `export default { include: ["*.ts"], suffix: "B" };`);
    expect((await open({})).configIdentity).not.toBe(first.configIdentity);
  });
});
