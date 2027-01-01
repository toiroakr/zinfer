import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "pathe";

const SPECIFIER = /(?:\bfrom|\bimport|\brequire)\s*\(?\s*["']([^"'\n]+)["']/g;
const SCRIPT = /\.[cm]?[jt]sx?$/;

function isFile(path: string): boolean {
  return statSync(path, { throwIfNoEntry: false })?.isFile() ?? false;
}

function nearestManifest(file: string): string | undefined {
  for (let dir = dirname(file); dirname(dir) !== dir; dir = dirname(dir)) {
    const manifest = join(dir, "package.json");
    if (existsSync(manifest)) return manifest;
  }
  return undefined;
}

/** Manifests of the project's own files, whose `imports` and `exports` decide what a name resolves to. */
export function ownManifests(programFiles: readonly string[]): string[] {
  const dirs = new Map(
    programFiles
      .filter((file) => !file.includes("/node_modules/"))
      .map((file) => [dirname(file), file]),
  );
  return [...new Set([...dirs.values()].map(nearestManifest))].filter(
    (manifest) => manifest !== undefined,
  );
}

/** Code a package's manifest names, for declarations that are kept apart from it. */
function packageCode(manifest: string): string[] {
  const targets: string[] = [];
  const collect = (value: unknown): void => {
    if (typeof value === "string") targets.push(resolve(dirname(manifest), value));
    else if (value && typeof value === "object") Object.values(value).forEach(collect);
  };
  try {
    const { main, module, exports } = JSON.parse(readFileSync(manifest, "utf8"));
    collect([main, module, exports]);
  } catch {
    return [];
  }
  return targets.filter((file) => /\.[cm]?js$/.test(file) && isFile(file));
}

/**
 * Files that running the schema modules reads and their program does not
 * contain: JavaScript, JSON, and the code behind declaration files. A package
 * in `node_modules` is represented by its manifest, as it changes by an install.
 *
 * @param resolveModule - Finds the file a non-relative specifier names
 */
export function runtimeFiles(
  programFiles: readonly string[],
  resolveModule: (specifier: string, importer: string) => string | undefined,
): string[] {
  const seen = new Set(programFiles);
  const found = new Set<string>();
  const manifests = new Map<string, string | undefined>();
  const resolved = new Map<string, string | undefined>();
  const queue = [...programFiles];

  const add = (file: string): void => {
    if (seen.has(file)) return;
    seen.add(file);
    found.add(file);
    queue.push(file);
  };
  const locate = (specifier: string, importer: string): string | undefined => {
    if (/^\.\.?(?:\/|$)/.test(specifier)) {
      const path = resolve(dirname(importer), specifier);
      return ["", ".js", ".mjs", ".cjs", ".json", "/index.js"]
        .map((suffix) => path + suffix)
        .find(isFile);
    }
    const key = `${nearestManifest(importer)}\0${specifier}`;
    if (!resolved.has(key)) resolved.set(key, resolveModule(specifier, importer));
    return resolved.get(key);
  };

  for (let file = queue.pop(); file !== undefined; file = queue.pop()) {
    const dir = dirname(file);
    if (!manifests.has(dir)) manifests.set(dir, nearestManifest(file));
    const manifest = manifests.get(dir);
    if (manifest) found.add(manifest);
    if (file.includes("/node_modules/")) continue;

    const declaration = /\.d\.([cm]?)ts$/.exec(file);
    if (declaration) {
      const code = `${file.slice(0, declaration.index)}.${declaration[1]}js`;
      if (isFile(code)) add(code);
      else if (manifest) packageCode(manifest).forEach(add);
      continue;
    }
    if (!SCRIPT.test(file)) continue;
    for (const [, specifier] of readFileSync(file, "utf8").matchAll(SPECIFIER)) {
      if (specifier.startsWith("node:")) continue;
      const target = locate(specifier, file);
      if (target) add(target);
    }
  }
  return [...found].sort();
}
