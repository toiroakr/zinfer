import type { CLIOptionsBase, CliBindings } from "../cli-runner.js";
import type { InferConfig } from "../config-loader.js";
import { getErrorMessage } from "../logger.js";
import { optionDiagnostics } from "./options.js";
import { configCandidates, MappedProject, type OpenProjectParams } from "./project.js";
import type { ReopenSignal } from "./reopen-signal.js";
import type { JsonRpcHandler } from "./rpc.js";
import { SchemaFileWatcher } from "./schema-file-watcher.js";

type PositionEncoding = "utf-8" | "utf-16";

interface TransformParams {
  fileName: string;
  content: string;
  projectHandle: string;
}

const EMPTY_MODULE = "export {};\n";
const FILE_DIAGNOSTIC_CODE = 1;
/** `SpanMapKind.Atom`: the span maps as a whole. */
const ATOM = 1;
/** `SpanMapFeature.Definition | SpanMapFeature.TypeDefinition`. */
const DEFINITION_FEATURES = 8 | 16;

/** Creates a handler for each method of TypeScript's content mapper protocol. */
export function createContentMapperHandlers<
  TConfig extends InferConfig,
  TCLIOptions extends CLIOptionsBase,
>(
  bindings: CliBindings<TConfig, TCLIOptions>,
  signal: Pick<ReopenSignal, "file" | "request">,
): Record<"initialize" | "openProject" | "transform" | "closeProject", JsonRpcHandler> {
  const { toolName } = bindings;
  let encoding: PositionEncoding = "utf-16";
  const projects = new Map<
    string,
    { project: MappedProject<TConfig, TCLIOptions>; watcher: SchemaFileWatcher } | string
  >();

  const lengthOf = (text: string): number =>
    encoding === "utf-16" ? text.length : Buffer.byteLength(text);
  const failure = (messageText: string) => ({
    extension: ".ts",
    text: EMPTY_MODULE,
    mappings: [],
    diagnostics: [{ messageText, start: 0, length: 0, code: FILE_DIAGNOSTIC_CODE }],
  });
  const close = (projectHandle: string): void => {
    const opened = projects.get(projectHandle);
    if (typeof opened === "object") opened.watcher.close();
    projects.delete(projectHandle);
  };

  return {
    initialize(params) {
      const { positionEncodings } = (params ?? {}) as { positionEncodings?: PositionEncoding[] };
      encoding = positionEncodings && !positionEncodings.includes("utf-16") ? "utf-8" : "utf-16";
      return { positionEncoding: encoding, diagnosticSource: toolName };
    },

    async openProject(rawParams) {
      const params = rawParams as OpenProjectParams;
      const { projectHandle } = params;
      const diagnostics = optionDiagnostics(params.options ?? {});
      const configFiles = new Set(configCandidates(toolName, params));
      close(projectHandle);
      try {
        const project = await MappedProject.open(bindings, params, configFiles);
        const watcher = new SchemaFileWatcher(project.search, project.schemaFiles, () =>
          signal.request(),
        );
        projects.set(projectHandle, { project, watcher });
        return {
          configIdentity: project.configIdentity,
          watchedFiles: [...project.watchedFiles, ...(signal.file ? [signal.file] : [])],
          optionDiagnostics: diagnostics,
        };
      } catch (error) {
        // Reported where the types are imported from: an error response would not say what is wrong.
        const problem = getErrorMessage(error);
        projects.set(projectHandle, problem);
        return {
          configIdentity: `error: ${problem}`,
          watchedFiles: [...configFiles],
          optionDiagnostics: diagnostics,
        };
      }
    },

    async transform(params) {
      const { fileName, content, projectHandle } = params as TransformParams;
      const opened = projects.get(projectHandle);
      if (!opened) return failure("The project is not open; restart the TypeScript server");
      if (typeof opened === "string") return failure(opened);
      try {
        const text = await opened.project.generateTypes(fileName);
        return {
          extension: ".ts",
          text,
          diagnostics: [],
          mappings: [[0, lengthOf(text), 0, lengthOf(content), ATOM, DEFINITION_FEATURES]],
        };
      } catch (error) {
        return failure(getErrorMessage(error));
      }
    },

    closeProject(params) {
      close((params as { projectHandle: string }).projectHandle);
      return null;
    },
  };
}
