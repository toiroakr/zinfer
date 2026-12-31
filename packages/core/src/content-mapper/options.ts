import type { InferConfig } from "../config-loader.js";

type OptionType = "boolean" | "string" | "string map";

/** The config fields that decide what a generated type looks like, which is all a mapper needs. */
const TYPE_OPTIONS = {
  inputOnly: "boolean",
  outputOnly: "boolean",
  mergeSame: "boolean",
  suffix: "string",
  inputSuffix: "string",
  outputSuffix: "string",
  map: "string map",
  withDescriptions: "boolean",
  inlineTypeReferences: "string",
  brandStrategy: "string",
} as const satisfies Record<string, OptionType>;

/** Option naming the config file to read instead of the one next to tsconfig.json. */
export const CONFIG_OPTION = "config";

const OPTIONS: Record<string, OptionType> = { [CONFIG_OPTION]: "string", ...TYPE_OPTIONS };
const OPTION_DIAGNOSTIC_CODE = 2;

export interface OptionDiagnostic {
  path: string[];
  messageText: string;
  code: number;
}

function hasType(value: unknown, type: OptionType): boolean {
  if (type !== "string map") return typeof value === type;
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    Object.values(value).every((item) => typeof item === "string")
  );
}

/** Reports unknown and mistyped entries of the mapper's `options` in tsconfig.json. */
export function optionDiagnostics(options: Record<string, unknown>): OptionDiagnostic[] {
  return Object.entries(options).flatMap(([key, value]) => {
    const type = Object.hasOwn(OPTIONS, key) ? OPTIONS[key] : undefined;
    if (type && hasType(value, type)) return [];
    const messageText = type
      ? `"${key}" must be a ${type}`
      : `Unknown option "${key}"; expected one of ${Object.keys(OPTIONS).join(", ")}`;
    return [{ path: [key], messageText, code: OPTION_DIAGNOSTIC_CODE }];
  });
}

/**
 * Combines the config file with the mapper's `options`, which take precedence
 * as CLI flags do. Fields about finding inputs and writing outputs are dropped.
 */
export function typeOptions<TConfig extends InferConfig>(
  fileConfig: TConfig,
  options: Record<string, unknown>,
): TConfig {
  const merged: Record<string, unknown> = { ...fileConfig, ...options };
  const picked = Object.keys(TYPE_OPTIONS).flatMap((key) =>
    merged[key] === undefined ? [] : [[key, merged[key]]],
  );
  return {
    ...Object.fromEntries(picked),
    ...(fileConfig.schemas && { schemas: fileConfig.schemas }),
  } as TConfig;
}
