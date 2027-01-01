import { dirname, relative } from "pathe";
import type { Project } from "../compiler.js";

/** ESM and CommonJS, as TypeScript numbers them; a package can have declarations for each. */
const RESOLUTION_MODES = [99, 1] as const;

const REFERENCE = /(\bfrom |\bimport\()"([^"\\]+)"/g;
/** A package name, or a `#` name from the `imports` of the project's `package.json`. */
const PACKAGE_NAME = /^(?:#|(?:@[\w.~-]+\/)?[\w~-][\w.~-]*(?:\/|$))/;

/**
 * Points references to packages at the declarations the schemas use.
 *
 * The generated module stands for a file inside the tool's own package, where a
 * package name can resolve to another copy than in the project, or to nothing,
 * and a `#` name to nothing at all.
 *
 * @param outputPath - File the content stands for
 * @param programFiles - Files the schemas' program consists of
 */
export function bindPackageReferences(
  content: string,
  outputPath: string,
  programFiles: readonly string[],
  project: Project,
): string {
  const program = new Set(programFiles);
  // One file for each directory: resolution does not depend on the file's name.
  const importers = [
    ...new Map(
      programFiles
        .filter((file) => !file.includes("/node_modules/"))
        .map((file) => [dirname(file), file]),
    ).values(),
  ];
  const resolved = new Map<string, string>();

  const resolve = (name: string): string => {
    const own = project.resolveModule(name, outputPath, RESOLUTION_MODES[0])?.resolvedFileName;
    if (own && program.has(own)) return name;
    for (const importer of importers) {
      for (const mode of RESOLUTION_MODES) {
        const file = project.resolveModule(name, importer, mode)?.resolvedFileName;
        if (!file || !program.has(file)) continue;
        const path = relative(dirname(outputPath), file).replace(/(?:\.d)?\.([cm]?)tsx?$/, ".$1js");
        return path.startsWith(".") ? path : `./${path}`;
      }
    }
    return name;
  };

  return content.replace(REFERENCE, (reference, keyword: string, name: string) => {
    if (!PACKAGE_NAME.test(name)) return reference;
    let target = resolved.get(name);
    if (target === undefined) resolved.set(name, (target = resolve(name)));
    return `${keyword}"${target}"`;
  });
}
