import { createHash } from "node:crypto";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { basename, dirname, relative, resolve } from "pathe";
import {
  addDescriptionsToResults,
  createNameMapper,
  getFilteredResults,
  validateOptions,
  type CLIOptionsBase,
  type CliBindings,
} from "../cli-runner.js";
import { Project } from "../compiler.js";
import { ConfigLoader, type ConfigLoadResult, type InferConfig } from "../config-loader.js";
import { FileResolver } from "../file-resolver.js";
import { getErrorMessage } from "../logger.js";
import type { ExtractResult } from "../types.js";
import { importConfig } from "./config-importer.js";
import { CACHE_OPTION, CONFIG_OPTION, mapperConfig } from "./options.js";
import { bindPackageReferences } from "./package-references.js";
import { ownManifests, runtimeFiles } from "./runtime-files.js";
import { TypesCache } from "./types-cache.js";

export interface OpenProjectParams {
  configFileName: string;
  projectHandle: string;
  options?: Record<string, unknown> | null;
  compilerOptions?: Record<string, unknown>;
}

function readText(file: string): string {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return "";
  }
}

function realPath(file: string): string {
  try {
    return resolve(realpathSync(file));
  } catch {
    return resolve(file);
  }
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

/** Where a project's schema modules are looked for. */
export interface SchemaSearch {
  include: string[];
  exclude?: string[];
  /** Directory the patterns are relative to. */
  baseDir: string;
}

export async function findSchemaFiles(search: SchemaSearch): Promise<string[]> {
  const files = await new FileResolver().resolveInputFiles(
    search.include,
    search.baseDir,
    search.exclude,
  );
  return [...new Set(files.map(realPath))].sort();
}

/** One tsconfig TypeScript has opened: its settings, and what its schemas' types depend on. */
export class MappedProject<TConfig extends InferConfig, TCLIOptions extends CLIOptionsBase> {
  private constructor(
    private readonly bindings: CliBindings<TConfig, TCLIOptions>,
    private readonly tsconfigPath: string | undefined,
    private readonly config: TConfig,
    private readonly compiler: Project,
    private readonly programFiles: readonly string[],
    readonly search: SchemaSearch,
    readonly schemaFiles: string[],
    /** Files whose change makes TypeScript open the project again. */
    readonly watchedFiles: string[],
    /** Fingerprint of everything the generated types depend on. */
    readonly configIdentity: string,
    private readonly cache: TypesCache | undefined,
    /** Whether what the cache's key was made from is still what the files hold. */
    private readonly isCurrent: () => boolean,
  ) {}

  /**
   * @param configFiles - Files that can hold the configuration; those it imports are added
   * @throws if the configuration is invalid
   */
  static async open<TConfig extends InferConfig, TCLIOptions extends CLIOptionsBase>(
    bindings: CliBindings<TConfig, TCLIOptions>,
    params: OpenProjectParams,
    configFiles: Set<string>,
  ): Promise<MappedProject<TConfig, TCLIOptions>> {
    const { configFileName } = params;
    const options = params.options ?? {};
    const tsconfigPath = configFileName || undefined;
    const projectDir = tsconfigPath ? dirname(tsconfigPath) : process.cwd();
    const { config: fileConfig, configPath } = await loadConfig<TConfig>(
      bindings.toolName,
      projectDir,
      options[CONFIG_OPTION],
      (file) => configFiles.add(file),
    );
    const config = mapperConfig(fileConfig, options);
    validateOptions(config, bindings);
    if (!config.include?.length) {
      throw new Error(
        `No schema files are configured; set "include" in ${bindings.toolName}'s configuration file or in the content mapper's "options" in tsconfig.json`,
      );
    }

    const search: SchemaSearch = {
      include: config.include,
      exclude: config.exclude,
      baseDir: options.include || !configPath ? projectDir : dirname(configPath),
    };
    const schemaFiles = await findSchemaFiles(search);
    const compiler = new Project({ tsConfigFilePath: tsconfigPath });
    const cached = options[CACHE_OPTION] !== false;
    const { dependencies, runtime, ownOptions } = compiler.run(() => {
      const dependencies = compiler.getProgramFileNames(schemaFiles);
      return {
        dependencies,
        // Descriptions come from running the schemas, not from their types.
        runtime: config.withDescriptions
          ? runtimeFiles(
              dependencies,
              (name, importer) => compiler.resolveModule(name, importer)?.resolvedFileName,
            )
          : ownManifests(dependencies),
        ownOptions: compiler.getCompilerOptions(),
      };
    });

    const inputFiles = [...dependencies, ...runtime].sort();
    const hashInputs = (): string => {
      const contents = createHash("sha256").update(JSON.stringify(config));
      for (const file of schemaFiles) contents.update(`\0${relative(projectDir, file)}`);
      for (const file of inputFiles) {
        contents.update(`\0${relative(projectDir, file)}\0${readText(file)}`);
      }
      return contents.digest("hex");
    };
    const dependencyHash = hashInputs();
    const identify = (compilerOptions: object): string => {
      const {
        configFilePath: _,
        runExternalCode: __,
        ...rest
      } = compilerOptions as Record<string, unknown>;
      return createHash("sha256")
        .update(JSON.stringify([dependencyHash, rest]))
        .digest("hex");
    };

    return new MappedProject(
      bindings,
      tsconfigPath,
      config,
      compiler,
      dependencies,
      search,
      schemaFiles,
      [
        ...new Set([
          ...configFiles,
          // A dependency package changes by an install, which its content in the identity covers.
          ...inputFiles.filter((file) => !file.includes("/node_modules/") && existsSync(file)),
        ]),
      ],
      identify(params.compilerOptions ?? {}),
      // Extraction reads the tsconfig itself, so flags given to a compiler make no difference to it.
      cached ? new TypesCache(bindings.toolName, projectDir, identify(ownOptions)) : undefined,
      () => hashInputs() === dependencyHash,
    );
  }

  /**
   * Generates one module with the types of every schema, as `--outFile` does.
   * @param mappedFile - File the module stands for, which relative imports start from
   */
  async generateTypes(mappedFile: string): Promise<string> {
    let content = this.cache?.read();
    if (content === undefined) {
      const generated = await this.generate();
      content = generated.content;
      if (generated.complete && this.isCurrent()) this.cache?.write(content);
    }
    // Not cached: how imports are written also depends on what the mapped file's place resolves.
    const outputPath = resolve(realPath(dirname(mappedFile)), basename(mappedFile));
    const text = this.bindings.relativizeImportPaths(addImportExtensions(content), outputPath);
    return this.compiler.run(() =>
      bindPackageReferences(text, outputPath, this.programFiles, this.compiler),
    );
  }

  /** @returns The module with absolute import paths, and whether every schema could be described. */
  private async generate(): Promise<{ content: string; complete: boolean }> {
    const { bindings, config, schemaFiles } = this;
    const extractor = bindings.createExtractor(this.tsconfigPath);
    const descriptions = config.withDescriptions
      ? bindings.createDescriptionExtractor(this.tsconfigPath, { fresh: true })
      : undefined;
    const context = {
      inlineTypeReferences: config.inlineTypeReferences,
      importableFiles: new Set(schemaFiles),
      generatedSchemaNames: config.schemas && new Set(config.schemas),
    };
    const results: ExtractResult[] = [];
    let complete = true;
    const declared = new Map<string, { file: string; result: ExtractResult }>();
    for (const file of schemaFiles) {
      let found: ExtractResult[];
      try {
        found = getFilteredResults(extractor, file, config.schemas, context);
        if (descriptions && found.length > 0) {
          const exported = found.filter(
            ({ isExported, importedFrom }) => isExported && !importedFrom,
          );
          found = await addDescriptionsToResults(
            {
              async extractDescriptions(path, names) {
                const described = await descriptions.extractDescriptions(path, names);
                complete &&= exported.every(({ schemaName }) => described.has(schemaName));
                return described;
              },
            },
            file,
            found,
          );
        }
      } catch (error) {
        throw new Error(`${relative(this.search.baseDir, file)}: ${getErrorMessage(error)}`, {
          cause: error,
        });
      }
      for (const result of found) {
        if (result.isExported && !result.importedFrom) {
          const earlier = declared.get(result.schemaName);
          if (earlier) {
            // The same schema, reached again through a module that re-exports it.
            const { input, output } = earlier.result;
            if (input === result.input && output === result.output) continue;
            const names = [earlier.file, file].map((name) => relative(this.search.baseDir, name));
            throw new Error(
              `${names.join(" and ")} both export a schema named "${result.schemaName}"; rename one, or leave one file out with "exclude"`,
            );
          }
          declared.set(result.schemaName, { file, result });
        }
        results.push(result);
      }
    }
    if (declared.size === 0) {
      throw new Error(
        `No exported ${bindings.errorMessages.schemaLibraryName} schemas found in ${this.search.include.join(", ")} (relative to ${this.search.baseDir})`,
      );
    }

    const content = bindings.generateDeclarationFileContent(
      results,
      createNameMapper(config),
      {
        inputOnly: config.inputOnly,
        outputOnly: config.outputOnly,
        mergeSame: config.mergeSame,
      },
      config,
    );
    return { content, complete };
  }
}

/**
 * Directories to look for a configuration in: the tsconfig's own, then its
 * parents up to the root of the package it belongs to.
 */
function configDirectories(projectDir: string): string[] {
  const dirs: string[] = [];
  for (let dir = resolve(projectDir); ; dir = dirname(dir)) {
    dirs.push(dir);
    if (existsSync(resolve(dir, "package.json"))) return dirs;
    if (dirname(dir) === dir) return dirs.slice(0, 1);
  }
}

async function loadConfig<TConfig extends InferConfig>(
  toolName: string,
  projectDir: string,
  explicit: unknown,
  onImport: (file: string) => void,
): Promise<ConfigLoadResult<TConfig>> {
  const loader = new ConfigLoader<TConfig>({ toolName });
  const options = { importConfig: (path: string) => importConfig(path, onImport) };
  if (typeof explicit === "string") {
    return loader.loadFrom(resolve(projectDir, explicit), options);
  }
  for (const dir of configDirectories(projectDir)) {
    const loaded = await loader.load(dir, { ...options, throwOnError: true });
    if (loaded.configPath) return loaded;
  }
  return { config: {} as TConfig };
}

/** Files that can hold the project's configuration, whether or not they exist. */
export function configCandidates(toolName: string, params: OpenProjectParams): string[] {
  const projectDir = params.configFileName ? dirname(params.configFileName) : process.cwd();
  const explicit = params.options?.[CONFIG_OPTION];
  if (typeof explicit === "string") return [resolve(projectDir, explicit)];
  const names = [...new ConfigLoader({ toolName }).configFiles, "package.json"];
  return configDirectories(projectDir).flatMap((dir) => names.map((name) => resolve(dir, name)));
}
