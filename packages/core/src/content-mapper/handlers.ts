import { resolve } from "pathe";
import type { CLIOptionsBase } from "../cli-runner.js";
import type { InferConfig } from "../config-loader.js";
import { getErrorMessage } from "../logger.js";
import { EntryFileError, type Span } from "./entry-file.js";
import { optionDiagnostics } from "./options.js";
import {
  configCandidates,
  MappedProject,
  type ContentMapperOptions,
  type OpenProjectParams,
} from "./project.js";
import type { ReopenSignal } from "./reopen-signal.js";
import type { JsonRpcHandler } from "./rpc.js";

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
  mapper: ContentMapperOptions<TConfig, TCLIOptions>,
  signal: Pick<ReopenSignal, "file" | "request">,
): Record<"initialize" | "openProject" | "transform" | "closeProject", JsonRpcHandler> {
  const { toolName } = mapper.bindings;
  let encoding: PositionEncoding = "utf-16";
  const projects = new Map<
    string,
    { project: MappedProject<TConfig, TCLIOptions> } | { problem: string }
  >();
  /** Mapped files transformed for each tsconfig, kept while TypeScript reopens it. */
  const knownFiles = new Map<string, Set<string>>();
  const configOf = new Map<string, string>();

  const offset = (text: string, position: number): number =>
    encoding === "utf-16" ? position : Buffer.byteLength(text.slice(0, position));
  const failure = (content: string, messageText: string, span: Span) => {
    const start = offset(content, span.start);
    return {
      extension: ".ts",
      text: EMPTY_MODULE,
      mappings: [],
      diagnostics: [
        {
          messageText,
          start,
          length: offset(content, span.start + span.length) - start,
          code: FILE_DIAGNOSTIC_CODE,
        },
      ],
    };
  };

  return {
    initialize(params) {
      const { positionEncodings } = (params ?? {}) as { positionEncodings?: PositionEncoding[] };
      encoding = positionEncodings && !positionEncodings.includes("utf-16") ? "utf-8" : "utf-16";
      return { positionEncoding: encoding, diagnosticSource: toolName };
    },

    async openProject(rawParams) {
      const params = rawParams as OpenProjectParams;
      const { configFileName, projectHandle, options = {} } = params;
      configOf.set(projectHandle, configFileName);
      const diagnostics = optionDiagnostics(options);
      try {
        const project = await MappedProject.open(
          mapper,
          params,
          knownFiles.get(configFileName) ?? [],
        );
        projects.set(projectHandle, { project });
        return {
          configIdentity: project.configIdentity,
          watchedFiles: [...project.watchedFiles, signal.file],
          optionDiagnostics: diagnostics,
        };
      } catch (error) {
        // Reported on each mapped file: an error response would not say which setting is wrong.
        const problem = getErrorMessage(error);
        projects.set(projectHandle, { problem });
        return {
          configIdentity: `error: ${problem}`,
          watchedFiles: configCandidates(toolName, params),
          optionDiagnostics: diagnostics,
        };
      }
    },

    async transform(params) {
      const { fileName, content, projectHandle } = params as TransformParams;
      const start: Span = { start: 0, length: 0 };
      const opened = projects.get(projectHandle);
      if (!opened) {
        return failure(content, "The project is not open; restart the TypeScript server", start);
      }
      const configFileName = configOf.get(projectHandle)!;
      const known = knownFiles.get(configFileName) ?? new Set();
      const isNew = !known.has(fileName);
      knownFiles.set(configFileName, known.add(fileName));
      if ("problem" in opened) return failure(content, opened.problem, start);
      if (isNew && !opened.project.mappedFiles.has(resolve(fileName))) signal.request();
      try {
        const text = await opened.project.transform(fileName, content);
        return {
          extension: ".ts",
          text,
          diagnostics: [],
          mappings: [
            [
              0,
              offset(text, text.length),
              0,
              offset(content, content.length),
              ATOM,
              DEFINITION_FEATURES,
            ],
          ],
        };
      } catch (error) {
        const span = error instanceof EntryFileError ? error.span : start;
        return failure(content, getErrorMessage(error), span);
      }
    },

    closeProject(params) {
      const { projectHandle } = params as { projectHandle: string };
      projects.delete(projectHandle);
      configOf.delete(projectHandle);
      return null;
    },
  };
}
