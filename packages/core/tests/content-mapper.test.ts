import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { Readable } from "node:stream";
import { dirname, join } from "pathe";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CLIOptionsBase, CliBindings } from "../src/cli-runner.js";
import type { InferConfig } from "../src/config-loader.js";
import { EntryFileError, parseEntryFile } from "../src/content-mapper/entry-file.js";
import { createContentMapperHandlers } from "../src/content-mapper/handlers.js";
import { optionDiagnostics, typeOptions } from "../src/content-mapper/options.js";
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

describe("parseEntryFile", () => {
  const summarize = (text: string) =>
    parseEntryFile(text).map(({ specifier, names }) => [specifier, names?.map((n) => n.name)]);

  it("reads whole and partial re-exports, ignoring comments", () => {
    expect(
      summarize(`// schemas
export * from "./a";
export type * from './b'
/* some */ export { XSchema, type, } from "./c";`),
    ).toEqual([
      ["./a", undefined],
      ["./b", undefined],
      ["./c", ["XSchema", "type"]],
    ]);
  });

  it("locates the specifier and the names", () => {
    const text = `export { A } from "./a";`;
    const [source] = parseEntryFile(text);
    expect(text.slice(source.start, source.start + source.length)).toBe(`"./a"`);
    expect(source.names).toEqual([{ name: "A", start: 9, length: 1 }]);
  });

  it.each([
    ["", 0],
    [`const a = 1;`, 0],
    [`export * form "./a"`, 9],
    [`export { A as B } from "./a"`, 11],
    [`export * from "./a`, 14],
    [`export { A`, 10],
  ])("rejects %j at its position", (text, start) => {
    let error: unknown;
    try {
      parseEntryFile(text);
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(EntryFileError);
    expect((error as EntryFileError).span.start).toBe(start);
  });
});

describe("mapper options", () => {
  it("reports unknown and mistyped options at their path", () => {
    expect(
      optionDiagnostics({ mergeSame: "yes", outDir: "x", map: { A: 1 }, suffix: "Schema" }).map(
        ({ path }) => path,
      ),
    ).toEqual([["mergeSame"], ["outDir"], ["map"]]);
  });

  it("overrides the config file and drops input and output fields", () => {
    const fileConfig: InferConfig = { include: ["a"], outDir: "o", suffix: "S", mergeSame: true };
    expect(typeOptions(fileConfig, { suffix: "Schema" })).toEqual({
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
  const bindings = {
    toolName: "infer",
    errorMessages: { toolName: "infer", schemaLibraryName: "Test", schemaSyntaxExample: "" },
    createExtractor: () => ({
      extractAll: () => [{ schemaName: "é", input: "string", output: "string", isExported: true }],
      getSchemaNames: () => ["é"],
      extractMultiple: () => [],
    }),
    createDescriptionExtractor: () => ({ extractDescriptions: async () => new Map() }),
    mergeCliExtra: () => {},
    validateExtra: () => {},
    generateDeclarationFileContent: (results: { schemaName: string }[]) =>
      results.map(({ schemaName }) => `export type ${schemaName} = string;`).join("\n"),
    relativizeImportPaths: (content: string) => content,
  } as unknown as CliBindings<InferConfig, CLIOptionsBase>;

  interface Opened {
    configIdentity: string;
    watchedFiles: string[];
  }
  interface Transformed {
    text: string;
    diagnostics: { messageText: string; start: number; length: number }[];
    mappings: number[][];
  }

  function setup(encodings = ["utf-8", "utf-16"]) {
    const signal = { file: "/signal", request: vi.fn() };
    const handlers = createContentMapperHandlers({ bindings, extension: ".infer" }, signal);
    handlers.initialize({ positionEncodings: encodings });
    const tsconfig = write("tsconfig.json", JSON.stringify({ include: ["src"] }));
    return {
      signal,
      open: async (options?: Record<string, unknown>) =>
        (await handlers.openProject({
          configFileName: tsconfig,
          projectHandle: "p",
          options,
          compilerOptions: { strict: true },
        })) as Opened,
      transform: async (fileName: string, content: string) =>
        (await handlers.transform({ fileName, content, projectHandle: "p" })) as Transformed,
    };
  }

  it("watches the modules a schema depends on and changes identity with them", async () => {
    const mapped = write("src/user.infer", `export * from "./user";`);
    const user = write("src/user.ts", `import { role } from "./role"; export const user = role;`);
    const role = write("src/role.ts", `export const role = 1;`);
    const { open } = setup();
    const first = await open();
    expect(first.watchedFiles).toEqual(expect.arrayContaining([mapped, user, role, "/signal"]));
    expect((await open()).configIdentity).toBe(first.configIdentity);
    write("src/role.ts", `export const role = 2;`);
    expect((await open()).configIdentity).not.toBe(first.configIdentity);
  });

  it("covers a dependency package's content without watching it", async () => {
    write("src/a.infer", `export * from "./a";`);
    write("src/a.ts", `export { x } from "dep";`);
    write("node_modules/dep/package.json", `{"name":"dep","types":"./index.d.ts"}`);
    const dep = write("node_modules/dep/index.d.ts", `export const x: 1;`);
    const { open } = setup();
    const first = await open();
    expect(first.watchedFiles).not.toContain(dep);
    write("node_modules/dep/index.d.ts", `export const x: 2;`);
    expect((await open()).configIdentity).not.toBe(first.configIdentity);
  });

  it("finds a mapped file outside the tsconfig's include", async () => {
    const mapped = write("other/a.infer", `export * from "./a";`);
    write("other/a.ts", `export const a = 1;`);
    write("src/index.ts", ``);
    expect((await setup().open()).watchedFiles).toContain(mapped);
  });

  it("watches for a schema module that does not exist yet", async () => {
    const mapped = write("src/a.infer", `export * from "./a.js";`);
    const { open, transform } = setup();
    expect((await open()).watchedFiles).toContain(join(dir, "src/a.ts"));
    const result = await transform(mapped, `export * from "./a.js";`);
    expect(result.text).toBe("export {};\n");
    expect(result.diagnostics).toEqual([
      expect.objectContaining({
        messageText: 'Cannot find schema module "./a.js"',
        start: 14,
        length: 8,
      }),
    ]);
  });

  it("asks to be reopened once for a mapped file created later", async () => {
    const known = write("src/a.infer", `export * from "./a";`);
    write("src/a.ts", `export const a = 1;`);
    const { open, transform, signal } = setup();
    await open();
    await transform(known, `export * from "./a";`);
    expect(signal.request).not.toHaveBeenCalled();
    const created = write("src/b.infer", `export * from "./a";`);
    await transform(created, `export * from "./a";`);
    await transform(created, `export * from "./a";`);
    expect(signal.request).toHaveBeenCalledTimes(1);
    expect((await open()).watchedFiles).toContain(created);
  });

  it("maps the whole module in the encoding TypeScript accepts", async () => {
    const text = `export * from "./a"; // é`;
    const mapped = write("src/a.infer", text);
    write("src/a.ts", `export const a = 1;`);
    for (const [encodings, extra] of [
      [["utf-8", "utf-16"], 0],
      [["utf-8"], 1],
    ] as const) {
      const { open, transform } = setup([...encodings]);
      await open();
      const result = await transform(mapped, text);
      expect(result.text).toBe("export type é = string;");
      expect(result.mappings).toEqual([
        [0, result.text.length + extra, 0, text.length + extra, 1, 24],
      ]);
    }
  });

  it("reports a broken configuration on each mapped file and watches for its fix", async () => {
    const mapped = write("src/a.infer", `export * from "./a";`);
    const { open, transform } = setup();
    const opened = await open({ config: "./missing.mjs" });
    expect(opened.configIdentity).not.toBe("");
    expect(opened.watchedFiles).toContain(join(dir, "missing.mjs"));
    const { diagnostics } = await transform(mapped, `export * from "./a";`);
    expect(diagnostics[0].messageText).toContain("Config file not found");
  });

  it("reads a config file again after it changed", async () => {
    write("infer.config.mjs", `export default { suffix: "A" };`);
    const { open } = setup();
    const first = await open();
    await new Promise((done) => setTimeout(done, 20));
    write("infer.config.mjs", `export default { suffix: "B" };`);
    expect((await open()).configIdentity).not.toBe(first.configIdentity);
  });

  it("follows a symlinked project directory", async () => {
    write("real/a.infer", `export * from "./a";`);
    const source = write("real/a.ts", `export const a = 1;`);
    symlinkSync(join(dir, "real"), join(dir, "src"), "dir");
    expect((await setup().open()).watchedFiles).toContain(source);
  });
});
