import {
  createTypesPlugin,
  type TypesPlugin,
  type TypesPluginOptions,
} from "@zinfer-monorepo/core";
import { bindings } from "./cli-runner.js";

export type { TypesPlugin, TypesPluginOptions };

/**
 * Rolldown plugin that puts the types of `zinfer-mini/types` into bundled declarations.
 * Use it with rolldown-plugin-dts, which tsdown includes.
 */
export function zinferMiniTypes(options?: TypesPluginOptions): TypesPlugin {
  return createTypesPlugin(bindings, options);
}
