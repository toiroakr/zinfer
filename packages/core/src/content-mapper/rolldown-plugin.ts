import { resolve } from "pathe";
import type { CLIOptionsBase, CliBindings } from "../cli-runner.js";
import { Project } from "../compiler.js";
import type { InferConfig } from "../config-loader.js";
import { optionDiagnostics } from "./options.js";
import { configCandidates, MappedProject } from "./project.js";

export interface TypesPluginOptions {
  /** The tsconfig that enables the content mapper, relative to the bundler's `cwd`. Default: `tsconfig.json`. */
  tsconfig?: string;
}

type FileNames = string | ((chunk: any) => string);

/** The part of Rolldown's plugin interface this plugin uses, so Rolldown need not be installed. */
export interface TypesPlugin {
  name: string;
  buildStart(options: { cwd?: string }): void;
  load: {
    filter: { id: RegExp };
    handler(
      this: { addWatchFile(file: string): void },
      id: string,
    ): Promise<{ code: string } | undefined>;
  };
  outputOptions(options: { entryFileNames?: FileNames; chunkFileNames?: FileNames }): any;
}

const DECLARATION = /\.d\.ts$/;

/** The mapper's `options` in the tsconfig, its `extends` included. */
function mapperOptions(toolName: string, tsconfig: string): Record<string, unknown> {
  const { contentMappers } = new Project({ tsConfigFilePath: tsconfig }).getRawConfig() as {
    contentMappers?: { package?: string; options?: Record<string, unknown> }[];
  };
  const options = contentMappers?.find((mapper) => mapper.package === toolName)?.options ?? {};
  const [problem] = optionDiagnostics(options);
  if (problem) throw new Error(`${tsconfig}: ${problem.messageText}`);
  return options;
}

/**
 * Supplies the declarations of a tool's mapped file to rolldown-plugin-dts,
 * which does not run content mappers for files inside `node_modules`.
 */
export function createTypesPlugin<TConfig extends InferConfig, TCLIOptions extends CLIOptionsBase>(
  bindings: CliBindings<TConfig, TCLIOptions>,
  { tsconfig = "tsconfig.json" }: TypesPluginOptions = {},
): TypesPlugin {
  const { toolName } = bindings;
  let configFileName = resolve(tsconfig);
  const typesModule = new RegExp(`^.*[\\\\/]node_modules[\\\\/]${toolName}[\\\\/](?=types\\.)`);

  // Unbundled output mirrors source paths, and npm leaves `node_modules` out of a package.
  const rename = (names: FileNames | undefined): FileNames | undefined =>
    names === undefined
      ? undefined
      : (chunk: { name: string }) => {
          const renamed = {
            ...chunk,
            name: `/${chunk.name}`.replace(typesModule, `${toolName}/`).replace(/^\//, ""),
          };
          const template = typeof names === "function" ? names(renamed) : names;
          return template.replaceAll("[name]", renamed.name);
        };

  return {
    name: `${toolName}:types`,
    buildStart({ cwd }) {
      if (cwd) configFileName = resolve(cwd, tsconfig);
    },
    load: {
      filter: {
        id: new RegExp(`[\\\\/]node_modules[\\\\/]${toolName}[\\\\/]types\\.${toolName}\\.d\\.ts$`),
      },
      async handler(id) {
        const params = {
          configFileName,
          projectHandle: configFileName,
          options: mapperOptions(toolName, configFileName),
        };
        const configFiles = new Set(configCandidates(toolName, params));
        const project = await MappedProject.open(bindings, params, configFiles);
        for (const file of project.watchedFiles) this.addWatchFile(file);
        return { code: await project.generateTypes(id.replace(DECLARATION, "")) };
      },
    },
    outputOptions: (options) => ({
      ...options,
      entryFileNames: rename(options.entryFileNames),
      chunkFileNames: rename(options.chunkFileNames),
    }),
  };
}
