import { createHash } from "node:crypto";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { basename, dirname, relative, resolve } from "pathe";
import { glob } from "glob";
import {
  addDescriptionsToResults,
  createNameMapper,
  getFilteredResults,
  validateOptions,
  type CLIOptionsBase,
  type CliBindings,
} from "../cli-runner.js";
import { Project } from "../compiler.js";
import { ConfigLoader, type InferConfig } from "../config-loader.js";
import type { ExtractResult } from "../types.js";
import { EntryFileError, parseEntryFile, type SchemaSource } from "./entry-file.js";
import { CONFIG_OPTION, typeOptions } from "./options.js";

export interface ContentMapperOptions<
  TConfig extends InferConfig = InferConfig,
  TCLIOptions extends CLIOptionsBase = CLIOptionsBase,
> {
  bindings: CliBindings<TConfig, TCLIOptions>;
  /** Extension of the files the mapper handles, dot included. */
  extension: string;
}

export interface OpenProjectParams {
  configFileName: string;
  projectHandle: string;
  options?: Record<string, unknown>;
  compilerOptions?: Record<string, unknown>;
}

/** A schema module, resolved. */
interface ResolvedSource extends SchemaSource {
  /** Real path of the module, or undefined when it cannot be found. */
  file: string | undefined;
}

function readText(file: string): string | undefined {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return undefined;
  }
}

function realPath(file: string): string {
  try {
    return resolve(realpathSync(file));
  } catch {
    return resolve(file);
  }
}

function relativeSpecifier(fromDir: string, file: string): string {
  const path = relative(fromDir, file);
  return path.startsWith(".") ? path : `./${path}`;
}

/** Where a module that does not exist yet would be created, for the specifier's usual spellings. */
function expectedSourceFile(mappedFile: string, specifier: string): string | undefined {
  if (!specifier.startsWith(".")) return undefined;
  const path = resolve(dirname(mappedFile), specifier);
  return /\.[cm]?tsx?$/.test(path) ? path : `${path.replace(/\.js$/, "")}.ts`;
}

const RUNTIME_EXTENSIONS = [
  [".ts", ".js"],
  [".tsx", ".js"],
  [".d.ts", ".js"],
  [".mts", ".mjs"],
  [".cts", ".cjs"],
] as const;

/**
 * Adds the file extension to `import("/absolute/path")` references. Extraction
 * leaves it out, which `node16` and `nodenext` resolution reject.
 */
export function addImportExtensions(content: string): string {
  return content.replace(/import\("((?:\/|[A-Za-z]:\/)[^"]+)"\)/g, (reference, path: string) => {
    const found = RUNTIME_EXTENSIONS.find(([extension]) => existsSync(path + extension));
    return found ? `import("${path}${found[1]}")` : reference;
  });
}

/**
 * One tsconfig TypeScript has opened: the settings its mapped files share, and
 * what their types depend on besides their own text.
 */
export class MappedProject<TConfig extends InferConfig, TCLIOptions extends CLIOptionsBase> {
  /** Files whose change makes TypeScript open the project again. */
  readonly watchedFiles: string[];
  /** Fingerprint of everything a transform depends on besides the mapped file's text. */
  readonly configIdentity: string;

  private constructor(
    private readonly bindings: CliBindings<TConfig, TCLIOptions>,
    private readonly tsconfigPath: string | undefined,
    private readonly config: TConfig,
    /** Mapped file that declares the types of each schema module exported whole. */
    private readonly declaringFiles: ReadonlyMap<string, string>,
    /** Mapped files whose dependencies `watchedFiles` covers. */
    readonly mappedFiles: ReadonlySet<string>,
    watchedFiles: Iterable<string>,
    configIdentity: string,
  ) {
    this.watchedFiles = [...new Set(watchedFiles)];
    this.configIdentity = configIdentity;
  }

  /**
   * @param knownFiles - Mapped files seen before that the tsconfig may not include
   * @throws if the configuration is invalid; see `configCandidates` for what to watch then
   */
  static async open<TConfig extends InferConfig, TCLIOptions extends CLIOptionsBase>(
    { bindings, extension }: ContentMapperOptions<TConfig, TCLIOptions>,
    params: OpenProjectParams,
    knownFiles: Iterable<string>,
  ): Promise<MappedProject<TConfig, TCLIOptions>> {
    const { options = {}, configFileName } = params;
    const tsconfigPath = configFileName || undefined;
    const projectDir = tsconfigPath ? dirname(tsconfigPath) : process.cwd();
    const loader = new ConfigLoader<TConfig>({ toolName: bindings.toolName });
    const { config: fileConfig } =
      typeof options[CONFIG_OPTION] === "string"
        ? await loader.loadFrom(resolve(projectDir, options[CONFIG_OPTION]), { fresh: true })
        : await loader.load(projectDir, { throwOnError: true, fresh: true });
    const config = typeOptions(fileConfig, options);
    validateOptions(config, bindings);

    const compiler = new Project({ tsConfigFilePath: tsconfigPath });
    return compiler.run(() => {
      const isMapped = (file: string) => file.endsWith(extension);
      const mappedFiles = [
        ...new Set(
          [
            ...compiler.getConfigFileNames().filter(isMapped),
            // Files reached only by an import are missing from the tsconfig's own list.
            ...glob.sync(`**/*${extension}`, {
              cwd: projectDir,
              absolute: true,
              nodir: true,
              ignore: "**/node_modules/**",
            }),
            ...knownFiles,
          ].map((file) => resolve(file)),
        ),
      ]
        .filter((file) => existsSync(file))
        .sort();

      const wholeModules = new Map<string, Set<string>>();
      const schemaFiles = new Set<string>();
      const missingFiles: string[] = [];
      for (const mappedFile of mappedFiles) {
        for (const source of resolveSources(compiler, mappedFile, readText(mappedFile) ?? "")) {
          if (!source.file) {
            const expected = expectedSourceFile(mappedFile, source.specifier);
            if (expected) missingFiles.push(expected);
            continue;
          }
          schemaFiles.add(source.file);
          if (source.names) continue;
          const owners = wholeModules.get(source.file) ?? new Set();
          wholeModules.set(source.file, owners.add(mappedFile));
        }
      }
      // A module two mapped files export has no single place to import its types from,
      // and a `schemas` filter can leave a module's types undeclared.
      const declaringFiles = new Map(
        config.schemas
          ? []
          : [...wholeModules].flatMap(([file, owners]) =>
              owners.size === 1 ? [[file, [...owners][0]] as const] : [],
            ),
      );

      const dependencies = compiler.getProgramFileNames([...schemaFiles]);
      const {
        configFilePath: _,
        runExternalCode: __,
        ...compilerOptions
      } = params.compilerOptions ?? {};
      const identity = createHash("sha256").update(JSON.stringify([config, compilerOptions]));
      for (const file of [...mappedFiles, ...[...dependencies].sort()]) {
        identity.update(`\0${relative(projectDir, file)}\0${readText(file) ?? ""}`);
      }
      return new MappedProject(
        bindings,
        tsconfigPath,
        config,
        declaringFiles,
        new Set(mappedFiles),
        [
          ...configCandidates(bindings.toolName, params),
          ...mappedFiles,
          ...missingFiles,
          // A dependency package changes by an install, which its content in the identity covers.
          ...dependencies.filter((file) => !file.includes("/node_modules/") && existsSync(file)),
        ],
        identity.digest("hex"),
      );
    });
  }

  /**
   * Generates the module a mapped file stands for.
   * @throws EntryFileError for a problem at a range of the file
   */
  async transform(mappedFile: string, text: string): Promise<string> {
    const { bindings, config } = this;
    const compiler = new Project({ tsConfigFilePath: this.tsconfigPath });
    const sources = compiler.run(() => resolveSources(compiler, mappedFile, text, true));

    const ownModules = sources.flatMap(({ file, names }) => (file && !names ? [file] : []));
    const importableFiles = new Set(
      config.schemas ? [] : [...this.declaringFiles.keys(), ...ownModules],
    );
    const extractor = bindings.createExtractor(this.tsconfigPath);
    const descriptions = config.withDescriptions
      ? bindings.createDescriptionExtractor(this.tsconfigPath, { fresh: true })
      : undefined;
    const results: ExtractResult[] = [];
    for (const { file, names, specifier, ...span } of sources) {
      if (!file) throw new EntryFileError(`Cannot find schema module "${specifier}"`, span);
      const available = names && extractor.getSchemaNames(file);
      for (const { name, ...nameSpan } of names ?? []) {
        if (available!.includes(name)) continue;
        throw new EntryFileError(`"${specifier}" exports no schema named "${name}"`, nameSpan);
      }
      let found = getFilteredResults(
        extractor,
        file,
        names?.map(({ name }) => name) ?? config.schemas,
        { inlineTypeReferences: config.inlineTypeReferences, importableFiles },
      );
      if (found.length === 0) {
        const { schemaLibraryName } = bindings.errorMessages;
        throw new EntryFileError(
          `"${specifier}" exports no ${schemaLibraryName} schema${config.schemas ? ' that the "schemas" config selects' : ""}`,
          span,
        );
      }
      if (descriptions) found = await addDescriptionsToResults(descriptions, file, found);
      results.push(...found);
    }

    const outputPath = resolve(realPath(dirname(mappedFile)), basename(mappedFile));
    const importSources = new Map<string, string>();
    for (const { schemaName, importedFrom } of results) {
      if (!importedFrom || ownModules.includes(realPath(importedFrom))) continue;
      const declaringFile = this.declaringFiles.get(realPath(importedFrom));
      if (!declaringFile) continue;
      importSources.set(
        schemaName,
        relativeSpecifier(dirname(outputPath), realPath(declaringFile)),
      );
    }
    const content = bindings.generateDeclarationFileContent(
      results,
      createNameMapper(config),
      {
        inputOnly: config.inputOnly,
        outputOnly: config.outputOnly,
        mergeSame: config.mergeSame,
        importSources,
      },
      config,
    );
    return bindings.relativizeImportPaths(addImportExtensions(content), outputPath);
  }
}

/** Files that can hold the project's configuration, whether or not they exist. */
export function configCandidates(toolName: string, params: OpenProjectParams): string[] {
  const projectDir = params.configFileName ? dirname(params.configFileName) : process.cwd();
  const explicit = params.options?.[CONFIG_OPTION];
  const names =
    typeof explicit === "string"
      ? [explicit]
      : [...new ConfigLoader({ toolName }).configFiles, "package.json"];
  return names.map((name) => resolve(projectDir, name));
}

function resolveSources(
  compiler: Project,
  mappedFile: string,
  text: string,
  strict = false,
): ResolvedSource[] {
  let sources: SchemaSource[];
  try {
    sources = parseEntryFile(text);
  } catch (error) {
    if (strict || !(error instanceof EntryFileError)) throw error;
    return [];
  }
  return sources.map((source) => {
    const resolved = compiler.resolveModule(source.specifier, mappedFile)?.resolvedFileName;
    return { ...source, file: resolved && realPath(resolved) };
  });
}
