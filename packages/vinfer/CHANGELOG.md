# vinfer

## 0.4.10

### Patch Changes

- e4dd9de: fix(deps): update dependency glob to ^15.0.12
- 7ca5ca9: fix(deps): update dependency glob to ^15.0.14
- 0db0452: fix(deps): update dependency glob to ^15.0.15

## 0.4.9

### Patch Changes

- d2c4961: Keep every member of a union that mixes exported schemas with members written inline. `z.union([CatSchema, DogSchema, z.string()])` was previously generated as `CatInput | DogInput`, without `string`.
- 328148c: Keep `| null` in generated types when a nullable wrapper is applied to a named schema, such as `AddressSchema.nullable()` or `v.nullable(AddressSchema)`, and `| undefined` for `v.undefinedable(AddressSchema)`. They were previously dropped, leaving only `AddressInput`. In vinfer, `v.record(v.string(), v.nullable(AddressSchema))` now keeps them on the record's values too, and a recursive getter such as `v.array(v.nullable(SelfSchema))` puts `| null` on the elements instead of the array. In zinfer, `.array()` is also no longer dropped after another method, as in `AddressSchema.describe("...").array()`.
- c0aa329: Add a TypeScript 7.1 content mapper. With `"contentMappers": [{ "package": "zinfer" }]` in `tsconfig.json`, `import type { User } from "zinfer/types"` (`zinfer-mini/types`, `vinfer/types`) gives the types of the schemas that the configuration file includes, with no generated files.
- 1308ac2: Keep the content mapper's types in `node_modules/.cache`, so type checks after the first do not generate them again, and add a Rolldown plugin (`zinferTypes` from `zinfer/rolldown`, `zinferMiniTypes` from `zinfer-mini/rolldown`, `vinferTypes` from `vinfer/rolldown`) that puts the types of `zinfer/types` into bundled declarations. Schemas can also take types from `#` imports of their `package.json`.

## 0.4.8

### Patch Changes

- cc3ea5f: fix(deps): update dependency glob to ^15.0.3
- 95637a8: fix(deps): update dependency glob to ^15.0.5
- 9bc34b1: fix(deps): update dependency glob to ^15.0.7
- 0418694: chore(deps): update typescript to v7.1.2
- e9e2a45: fix(deps): update dependency glob to ^15.0.8
- 85fa857: fix(deps): update dependency glob to ^15.0.9
- 90d4689: fix(deps): update dependency glob to ^15.0.10
- a0325e2: fix(deps): update dependency glob to ^15.0.11

## 0.4.7

### Patch Changes

- 398bebb: fix(deps): update dependency glob to ^15.0.2

## 0.4.6

### Patch Changes

- 488e62e: Preserve literal placeholder tokens in output filenames, ignore inherited properties in custom type-name mappings, and honor CLI mappings for prototype-like schema names.

## 0.4.5

### Patch Changes

- e4c6a72: fix(deps): update dependency glob to ^15.0.0

## 0.4.4

### Patch Changes

- a3c3771: feat: a generated file whose content equals the file already on disk is no longer rewritten, so its mtime stays put (the log line reads `Unchanged:` instead of `Generated:`). A new `format` config option, `(content, filePath) => string | Promise<string>`, formats each generated file before that comparison, so a project's formatter no longer has to run afterwards and rewrite every file.

## 0.4.3

### Patch Changes

- 9ab013c: fix(deps): remove the unused `typescript` peer dependency. The packages analyze types through the bundled `typescript-native`, so the project's own `typescript` is not required.
- 5aa38b3: fix(deps): update dependency glob to ^14.0.4
- 3207bb4: fix(deps): update dependency commander to ^15.1.0

## 0.4.2

### Patch Changes

- 22cf8fb: fix(deps): update dependency glob to v14

## 0.4.1

### Patch Changes

- 22f8aff: Speed up generation on the native TypeScript compiler. Adding and removing the temporary types used to read each schema's type, and adding a file whose text the program has already loaded unchanged from disk, no longer rebuild the whole native program; the program is updated in place instead. Generating the 14 schema files of `tailor-platform/sdk`'s `packages/sdk` now takes about 2.2s of wall time and 4.8s of CPU time, against about 4.2s and 6.9s with zinfer 0.4.7 and about 8-12s and 29s with 0.5.0.

## 0.4.0

### Minor Changes

- ccc1d8b: Use TypeScript 7.1 Beta's native compiler API for schema detection, module resolution, and input/output type extraction. The compiler is installed under the `typescript-native` alias so consumers can keep their existing TypeScript version. ts-morph is no longer a runtime dependency. Development type checks and generated-code tests use the same compiler's CLI, replacing `@typescript/native-preview`.

  Generated property and literal-union ordering can change, and recursive declarations may reference exported source interfaces. `SchemaDetector` accepts native TypeScript AST nodes; callers using ts-morph should use the extractor's `getSchemaNames(filePath)` instead.

  Pass the originating synchronous native project to `new SchemaDetector(project)` when supplying native ASTs directly to preserve compiler options and virtual dependencies. The caller retains ownership of the API and snapshot.

  Direct schema detection reuses one owned compiler session for all type queries in a detection pass and releases it afterward.

## 0.3.5

### Patch Changes

- 2dabc2d: Switch the build tool from tsup + dts-bundle-generator to tsdown. No public API change; published file names and extensions (`dist/index.js`, `dist/index.d.ts`, `dist/cli.js`) are unchanged, though internal chunk hashes and one internally re-exported type name differ slightly due to the different bundler.
- e6002b5: Correct schema references after awaitAsync and verify Valibot 1.5 APIs and transformation input/output types.

## 0.3.4

### Patch Changes

- 023f777: Fix a non-exported, same-file self-recursive schema (`z.lazy()`/`v.lazy()` with an explicit `z.ZodType<T>`/`v.GenericSchema<T>` annotation, or a self-referencing getter) reached only inline through another exported schema being widened to `any` at its own recursion point, and at every _other_ reference to it, instead of keeping full type information.

  #518/#520 fixed the crash this caused by widening the recursion point to `any` as a stopgap - a real loss of type information not just at the schema's own recursion point, but at every other place the schema is referenced from. Such a schema is now promoted to its own non-exported local type declaration in the generated output file - the same treatment an exported schema already gets, minus the `export` keyword - so its recursion point, and every reference to it, point at that declaration instead of collapsing to `any`. Two promoted locals whose generated names would otherwise collide are disambiguated with a numeric suffix.

  A non-exported schema reached across files (its explicit annotation naming a type declared in another file, or imported from a file with no generated types of its own) still widens its recursion point to `any` - that stopgap is unchanged.

  Fixes #527

## 0.3.3

### Patch Changes

- c9b0522: Fix a schema promoted to a real generation target and typed with an explicit annotation against a type the tool itself previously generated (the standard pattern for a recursive schema) printing redundant `import("./output-file").Sibling` qualifiers for _other_ schemas that this same run also declares in that very output file, instead of bare `Sibling` references.

  TypeScript's printer only reaches for `import("...")` because the field's printing location can't see the sibling identifier locally - not because the type truly lives elsewhere. `relativizeImportPaths` now collapses a qualifier once it resolves to the output file's own path, matching every other same-file reference already printed without one (fixes #519).

  Also backfills zinfer-mini's dedicated `relativizeImportPaths` test coverage, which it had none of (only vinfer had a unit-test file for this function before).

## 0.3.2

### Patch Changes

- 6c3d649: Fix the non-exported variant of #455: a recursive schema (`z.lazy()`/`v.lazy()`) with an explicit `z.ZodType<T>`/`v.GenericSchema<T>` annotation, reached only inline through another exported schema (not exported itself), still printed an unresolved bare identifier at its recursion point - just a different, synthesized name (`<schema>Input`/`<schema>Output`) instead of the annotation's literal name.

  #455's fix rewrote the recursion point to the schema's own generated `<schema>Input`/`<schema>Output` name, but that name is only declared when the schema is exported (or imported from elsewhere) - the type-printer emits no declaration for a schema that is neither. A non-exported schema reached only inline through another schema traded one undeclared identifier for another. The recursion point now widens to `any` instead when the schema itself won't get a declaration, the same "no name to point at" fallback a getter-based self-reference with no declared name already falls back to.

  Fixes #518

## 0.3.1

### Patch Changes

- 83e3e8c: Fix the same-file/cross-file explicit-annotation self-reference rewrite (used by `z.lazy()`/`v.lazy()` recursive schemas) to correctly judge whether an identifier followed by `<...>` is a generic method signature's own name (`name<T>(): T`, which must not be rewritten) when the type-parameter list contains a quoted literal type argument with a bare `<`/`>` inside it, e.g. `name<'>'>(): T`.

  - **vinfer**: the method-name guard counted every `<`/`>` character toward the type-parameter list's balance, including ones that only appear inside a quoted literal like `'>'`. A literal such as `'>'` closed the scan one character early and made the guard misjudge whether `(` actually follows, so it could conclude the identifier is _not_ a method name. `replaceBareTypeName` would then substitute the schema's own generated type name into what is actually a method signature, corrupting it in the generated declaration. This guard had no quote-awareness at all before this fix.
  - **zinfer**: the guard already skipped quoted content, but its "is this quote closed" check only looked at the single character immediately before the closing quote (`text[i - 1] !== "\\"`), not backslash parity. A literal type argument whose printed text ends in an escaped backslash right before the closing quote (e.g. the printed form of the single-character string `a\`, `'a\\'`) was wrongly read as still inside the string, for the same reason `isEscaped()` exists elsewhere in this codebase. This is a narrow edge case, unlikely to be hit in practice.

  The same `isGenericMethodName` guard is also shared by the bare-type-reference promotion scan (the `--inline-type-references` expansion path), not just the `v.lazy()`/`z.lazy()` self-reference rewrite described above - so both fixes apply there too, for the same reason.

  Both packages' `isGenericMethodName`/`replaceBareTypeName` were duplicated, independently-written copies that had drifted out of sync (#509). They are now a single, quote-aware, backslash-parity-aware implementation shared from `packages/core`, along with the already-identical `escapeRegExp`/`isEscaped` helpers.

- fb9959e: Fix a same-file explicit type annotation that resolves to exactly a locally declared class, interface, or type alias (e.g. `v.GenericSchema<LocalClass, LocalClass>`) generating a circular type alias like `type FooInput = FooInput`, which failed to type-check. The reference is now qualified through an inline `import("...")` type instead, using whatever name the module actually exports the declaration under (a named export, a default export's `.default`, or a renamed export) - the same fix zinfer already had (#420). Non-exported local types are unaffected and keep the existing bare-identifier fallback.

  Fixes #506

## 0.3.0

### Minor Changes

- 73ab667: **Breaking:** Renamed `--inline-external-types` (and its config/API key `inlineExternalTypes: boolean`) to `--inline-type-references` (`inlineTypeReferences?: "project" | "all"`), and made it a scope instead of a boolean.

  "external" reads as node_modules-only (the opposite of what the flag does - `resolveModuleSourceFile()` never followed a bare package specifier), while the flag's actual subject is the `import("...").Name` reference TypeScript's printer synthesizes for a type invisible from the print location, whether that type lives in this project or a dependency.

  Migration:

  - CLI: replace `--inline-external-types` with `--inline-type-references` (bare, or `--inline-type-references=project`) for the same behavior as before.
  - Config file / programmatic API: replace `inlineExternalTypes: true` with `inlineTypeReferences: "project"`. `inlineExternalTypes` is no longer read - it is silently ignored, not an error.

  New: `--inline-type-references=all` additionally expands a reference into a plain `type`/`interface`/`enum` declared in a **dependency package**, resolved through TypeScript's own module resolution rather than filesystem probing (a `declare module "..."` ambient module with no backing file is still left as a reference, under either scope). This is what lets a type declared in a devDependency be inlined into the generated output, instead of leaving an `import("some-lib").Foo` reference that only resolves inside this project.

### Patch Changes

- a53b533: Fix a recursive schema (`z.lazy()`/`v.lazy()`) with an explicit `z.ZodType<T>`/`v.GenericSchema<T>` annotation whose `T` is a type imported from another file: the recursion point in the generated declaration printed the annotation's type name verbatim, unqualified and unresolved, instead of the schema's own generated type name.

  TypeScript's printer can't expand the imported type's structure again at its own recursion point - it falls back to the bare identifier, visible in the source file only via its own `import type`. Previously this was only rewritten when the annotation resolved to a type declared in the _same_ file (matching `lazy-schema.ts`'s same-file `JsonValueSchema` case); a cross-file annotation was left untouched, so the generated declaration referenced a name it never imports and failed to type-check standalone.

  Fixes #455

## 0.2.5

### Patch Changes

- d58d07a: Fix `buildImportSources()` (`packages/core`) so the module specifier it generates for a cross-file type reference always names a file that was actually written, consistent with `modulePathFor()`'s and `computeImportableFiles()`'s realpath fixes (#493/#467, #500/#495).

  When `outPattern` is used without `outDir`, `FileResolver.resolveOutputPath()` derives the output directory (and, via `[dir]`/`[name]` pattern substitution, sometimes the filename) from the input file's own path. `buildImportSources()` used to recompute the declaring file's output path by calling `resolveOutputPath()` again on `result.importedFrom` (a path as spelled by ts-morph's module resolution) - but on a symlinked working directory, that path can be spelled differently than the declaring file's own entry in the CLI's resolved file list even when both name the same physical file (per #495), and the recomputed path's directory _and filename_ could then diverge from what that file's own loop iteration actually wrote.

  The fix now builds a `resolvedFiles → outputPath` map up front, keyed by each file's realpath, and has `buildImportSources()` look up the declaring file's already-computed output path by that key instead of recomputing it - so the generated specifier's filename is always exactly what was written, never a recomputed guess. `resolveOutputPath()` is still called with each file's own caller-spelled path (never a realpath'd one) so its `[dir]`/`[name]` substitution is never fed a spelling that could change the computed filename.

  Like #495/#497's realpath fixes, this is a consistency fix: no discriminating end-to-end reproduction was found for this specific mismatch either (constructing one requires ts-morph to resolve a reference through a different symlink spelling than the referenced file's own CLI argument - and on this branch, `computeImportableFiles()`'s file-identity gate, not yet realpath'd pending #500, treats that mismatch as "not the same file" and falls back to inlining before `buildImportSources()` is ever reached). The added test exercises `outPattern` without `outDir` through a symlink and passes both before and after the fix - it's coverage for the scenario, not a regression reproduction.

- a57ec02: Fix `computeImportableFiles()` (`packages/core`) and the matching `isImportable` comparisons in both extractors to `realpathSync` before comparing file paths, consistent with `modulePathFor()`'s realpath fix in #493/#467.

  `computeImportableFiles()` canonicalized the CLI's resolved file list with `resolve()` only, while the paths it's compared against (`importInfo.sourceFilePath`, resolved through ts-morph's module resolution) can be realpath'd in some resolution paths. On a symlinked working directory (e.g. macOS's `/var` -> `/private/var` tmpdir), a mismatch here would silently degrade a cross-file schema reference into an inlined duplicate instead of referencing the other file's own generated type - the same class of bug already fixed for `modulePathFor()`.

  Like #497's vinfer port, this is a consistency fix: `computeImportableFiles()`'s own output and the extractors' comparisons are now symmetrically realpath'd, but no discriminating end-to-end reproduction was found (every construction tried had both sides of the comparison derived from the same anchor, so they always matched even before this fix).

## 0.2.4

### Patch Changes

- 08754f9: Deduplicate `escapeRegExp` into a shared `src/core/regexp.ts` module (matching zinfer's existing `regexp.ts`), instead of four independent copies of the same function in `extractor.ts`, `getter-resolver.ts`, `type-printer.ts`, and `valibot-bindings.ts`. Internal refactor, no behavior change.
- aee5473: Keep a brand applied directly to a tuple or an array. `__Normalize`'s array/tuple branch now leaves a type carrying symbol keys beyond an array's own well-known ones untouched, the same way the object branch already did - previously a branded fixed-length tuple was expanded into an object literal of every `Array.prototype` member, and a branded array silently lost its brand.
- 2ce9ff1: fix(deps): update dependency jiti to ^2.7.0
- ddb6137: Canonicalize the cycle-detection `visiting` keys in `resolveOrKeepImportText()` and `resolveReferenceOrFallback()` through `modulePathFor()` (realpath'd, extension-stripped) instead of building them from `SourceFile.getFilePath()` directly, so they stay consistent with every other module-path key the extractor computes - porting the same consistency fix already applied to zinfer.

## 0.2.3

### Patch Changes

- a6cdde4: Extract the schema-library-agnostic parts of zinfer and vinfer (CLI
  orchestration, config loading, error formatting, file/name/import resolution,
  and the type-normalization template - the AST-based schema extraction itself
  stays in each package) into an internal, unpublished `packages/core` package,
  so the two tools no longer duplicate this logic and drift out of sync with
  each other. `zinfer` and `vinfer` remain independently installable packages
  with unchanged public APIs; `packages/core`'s code is bundled into each
  package's published `dist/` at build time and is never a runtime dependency
  consumers need to install.

  As part of unifying the previously-duplicated CLI orchestration onto a single
  implementation, vinfer picks up four small behavior fixes that bring it in
  line with zinfer (previously only zinfer had these):

  - `--generate-tests` combined with `-d`/`--declaration` is now rejected with a
    clear error, instead of silently generating a broken test file.
  - Cross-file type references now account for output-path collisions (two
    input files that resolve to the same output path) instead of always
    trusting every resolved file, avoiding a reference to a declaration that
    might not actually exist in the generated output.
  - Validation and "no schemas found" errors are now formatted consistently
    through `InvalidOptionError`/`NoSchemasFoundError` (matching zinfer), so CLI
    error output is uniform between the two tools.
  - An explicitly requested config file (`--config <path>`) that fails to load
    or parse now throws instead of silently falling back to an empty
    configuration and continuing - matching zinfer's behavior for a path the
    user named explicitly. Auto-discovered config files (no `--config` flag)
    are unaffected: a missing or broken one still just warns and proceeds with
    no configuration, for both tools.

- 042a4df: fix(deps): update dependency glob to ^13.0.6

## 0.2.2

### Patch Changes

- fe83221: Move zinfer and vinfer into a single pnpm monorepo (toiroakr/zinfer, at
  packages/zinfer and packages/vinfer). No runtime or CLI behavior changes.
  `repository.url`/`repository.directory` in package.json are updated to point
  at the new monorepo location, which `publishConfig.provenance` validates
  against on publish.

## 0.2.1

### Patch Changes

- 1b00ee4: Add `--brand-strategy` (config `brandStrategy`) to control how a `.brand()`/`.flavor()` marker is represented in the generated output.

  The existing behavior - printing `Brand<"Tag">`/`Flavor<"Tag">` and importing `Brand`/`Flavor` from `"valibot"` - is now `--brand-strategy valibot-import` (the default, unchanged). `--brand-strategy local-symbol` instead declares a single `unique symbol` per generated file and prints a self-contained `{ readonly [__brand]: "Tag" }` / `{ readonly [__flavor]?: "Tag" }` property, so the generated output never imports valibot.

  `--brand-strategy local-symbol` cannot be combined with `--generate-tests`, since the generated companion test asserts full type equality against `v.InferOutput<>`/`v.InferInput<>`, which always carries valibot's own `Brand<Tag>`/`Flavor<Tag>` for a branded/flavored schema - a local-symbol marker is intentionally a different (self-contained) shape.

  Ported from [toiroakr/zinfer#462](https://github.com/toiroakr/zinfer/pull/462).

## 0.2.0

### Minor Changes

- 3699f73: Add `--inline-external-types` (config `inlineExternalTypes`) to replace an `import("...")` reference to a plain type reached through an explicit `v.GenericSchema<T>` annotation with that type's own structure, recursively across as many files as needed, instead of leaving the generated output pointing back at them. Off by default; existing generated output is unchanged unless the flag is set.

  - A reference that would recurse into itself, directly or through another file, is left as a resolvable `import(...)` at the point it would repeat. A same-file type that isn't exported has no importable name to fall back to, so a cycle through one is left as a bare (unresolved) identifier instead - the same known limitation already documented for a local explicit annotation.
  - A reference reached through a recursed-into file's own imports - printed by TypeScript as a bare name valid only in that file's own scope - is re-anchored to the same explicit, resolvable form before being embedded in the output.
  - A qualified name (e.g. an enum member, `Kind.A`) or a generic instantiation (`Box<string>`) is never expanded, only referenced - expanding just the base name would strand the rest against whatever replaced it.
  - A `typeof` operand and a method signature's own name are never expanded either, only referenced - substituting either would produce invalid syntax.
  - An enum whose member value ts-morph cannot statically resolve (e.g. initialized from a function call) is left unexpanded entirely, rather than silently printing a literal union narrower than the enum itself - this also fixes the same silent-narrowing bug in the existing (flag-independent) same-file enum expansion `resolveType()` already performed.

  Ported from [toiroakr/zinfer#446](https://github.com/toiroakr/zinfer/pull/446), [#447](https://github.com/toiroakr/zinfer/pull/447), and their review-fix follow-ups.

### Patch Changes

- bf9a76e: Fix a recursive getter field wrapped in `v.nullable()` losing its `| null` and being wrongly printed as an optional key (`?`) rather than a required one with a nullable value. `v.nullable()` and `v.undefinedable()` widen a field's value type without making the object key itself optional - unlike `v.optional()`, `v.exactOptional()`, and `v.nullish()`, which do. The getter resolver previously collapsed all of these into a single "is this wrapped in something" flag, so a `v.nullable()`-only recursive field ended up both missing `| null` in its printed type and incorrectly marked optional; a `v.undefinedable()`-only one was missing `| undefined` while also incorrectly marked optional. Both are now derived independently from the AST, matching Valibot's own `OptionalEntrySchema` semantics.
- 4845e93: Port several bug fixes from `toiroakr/zinfer`, plus two related fixes found while porting them:

  - Fix an enum-to-literal-union expansion bug: when a native `enum` referenced through `v.enum()` had a member whose value couldn't be statically resolved (e.g. initialized from a function call), the generated type silently dropped that member instead of the whole union, printing a type narrower than the enum itself and rejecting values TypeScript accepts. It now leaves the enum unexpanded in that case.
  - Fix three occurrences of a naive string-literal boundary check (`prevChar !== "\\"`) that misjudged a string ending in an even number of backslashes (e.g. `"a\\\\"`) as still escaped. Replaced with the correct backslash-parity check already used elsewhere in the codebase, shared through a new `string-scan.ts` module.
  - Fix `__Normalize` silently stripping the brand's symbol key - and with it the brand itself - from a schema branded as a whole object (`v.pipe(v.object({...}), v.brand("Tag"))`), instead of only from a branded field inside an object. (The same gap for a directly-branded tuple is deliberately left open; see the comment on `NORMALIZE_TYPE_DEFINITION` in `normalizer.ts` for why.)
  - Use Windows-compatible directory junctions instead of symlinks in the CLI runner tests, matching zinfer.

## 0.1.4

### Patch Changes

- 91b7d99: Fix corrupted `import(...)` paths in generated types when the working directory or an absolute `--outDir`/`--outFile` path goes through a symlink (e.g. macOS's `/var` -> `/private/var` tmpdir). The absolute path built from the schema's source directory and the output directory could resolve from different symlink bases, so the relative path computed between them walked all the way up to the filesystem root instead of staying short - both are now resolved to their real, symlink-free path before being compared.
- 86c6809: Fix `identifierPattern`-based name substitution in `type-printer.ts` rewriting an unrelated identifier that merely spells out another schema's generated `Input`/`Output` name.

  An explicit `v.GenericSchema<T>` annotation prints `T` verbatim, so its own text can contain arbitrary identifiers - including one that happens to match another schema's generated name. Two positions were rewritten anyway even though neither is a type reference to that schema:

  - the operand of a `typeof` type query (`typeof NodeInput`), corrupting a value reference into a type reference and producing a real compile error (`TS2693`)
  - a method's own name (`NodeInput(): string`), corrupting the method signature into invalid syntax

  Both positions are now excluded from every identifier substitution in the file - the schema-name-to-mapped-name rewrite, the recursion dependency lookup, and `mergeSame` unification.

## 0.1.3

### Patch Changes

- da167f4: Fix generated-name matching in `type-printer.ts` for schemas named starting with
  `$` or with Unicode identifier characters. Every name-matching regex there used
  `\b`, which is defined in terms of `\w` (`[A-Za-z0-9_]`) and so never matches a
  name that starts with `$` (legal at the start of a JS/TS identifier) or with a
  Unicode letter. For a schema like `$NodeSchema`, this silently broke:

  - name-replacement during `mergeSame` unification, leaving the un-renamed
    `$NodeSchemaInput`/`$NodeSchemaOutput` in the generated output instead of the
    mapped name
  - cross-file `import type` detection, producing an empty `import type { }`
    instead of importing the actual name

  All of the file's name-matching regexes now use a shared identifier-aware
  boundary check instead of `\b`.

- fcbb017: Fix recursive schema generation.

  - A recursive getter now prints its self-reference straight away. When the getter
    carries an explicit return type, TypeScript unfolds one whole copy of the
    schema before it reaches the recursion; that copy is collapsed away, so
    `children: Record<string, Self>` prints as `children: { [x: string]: Self; }`
    instead of an extra level of the same shape.
  - `v.description()` now reaches fields behind an index signature. A record's
    value schema is described at the path of the field holding the record, so the
    index signature no longer counts as a path segment of its own and inlined
    levels keep their TSDoc.
  - A reference to a generated type now survives being nested inside a schema that
    generates none. A non-exported schema still has to be inlined, but it is
    inlined from its own resolved form, so the named references it holds are kept
    instead of the whole structure being re-expanded.
  - A recursive schema imported from another generated file is referenced by name
    and `import type`d from that file, instead of being inlined into an
    approximation that lost its recursion point. When nothing declares a name for
    a recursive schema - neither this file nor another generated one - the
    recursion point keeps the index signature or array the getter describes rather
    than collapsing to a bare `any`. An aliased import (`import { X as Y }`) is
    bridged with `as` so the generated `import type` names the schema's actual
    export rather than the local alias, which the declaring file never uses.
  - `mergeSame` now merges recursive schemas: the two directions of a schema that
    names itself are compared with those self-references unified, so a recursive
    schema whose input and output agree emits a single type plus `type XInput = X`.
  - An optional key no longer prints `| undefined` twice. A mapped type copying an
    optional property whose declared type already names `undefined` makes
    TypeScript's printer spell it once from the property's type and once for the
    optional key, which surfaced through any `v.GenericSchema<T>` annotation whose
    `T` wrote `foo?: string | undefined`.
  - The `import()` types an explicit annotation carries are now rewritten to reach
    from the output file. TypeScript prints those specifiers relative to the schema
    file, so a relative one (`./types`) resolved to nothing from the output
    directory; projects using path aliases were unaffected.

## 0.1.2

### Patch Changes

- 5fa97c1: Fix `peerDependencies` lower bounds that Renovate could silently narrow without any accompanying source change:

  - `renovate.json`'s top-level `"rangeStrategy": "bump"` applied to every dependency type, including `peerDependencies`, overriding Renovate's built-in `peerDependencies` safeguard (which only kicks in when `rangeStrategy` is left unset, i.e. `"auto"`). The top-level setting is now `"auto"`, and explicit `packageRules` entries restore the previous per-depType behavior: `dependencies` keeps `rangeStrategy: "bump"`, `devDependencies` now uses `rangeStrategy: "pin"` (exact versions instead of `^` ranges, removing the ambiguity of a plain `pnpm install` drifting outside the lockfile between Renovate runs), and `peerDependencies` gets no explicit `rangeStrategy` (so it falls back to Renovate's safe default of `"widen"`) plus `automerge: false`, so peer floor changes always go through review.
  - `typescript`: `>=5.0.0` verified working (typecheck via both `tsgo` and `tsc`, plus the full test suite) at `5.0.2`, the lowest installable release satisfying that range (`5.0.0` itself was never published on npm).
  - `valibot`: `>=1.0.0` was **not** actually correct - `valibot@1.0.0` predates the `flavor`/`Flavor` API (added in 1.1.0), so `tests/fixtures/brand-schema.ts` failed to typecheck, and a `variant` schema type-declaration difference also broke `nested-inline-description-schema.ts`'s snapshot. CI had never installed a `valibot` version matching the declared floor, so this had gone unnoticed. The floor is corrected to `>=1.1.0`, the lowest version verified to pass typecheck and the full test suite.

  CI now has a `peer-floor` job (matrix: `typescript` alone, `valibot` alone, and both together) that installs each declared floor over the lockfile and runs typecheck + test against it, so any future floor claim is continuously verified rather than assumed.

## 0.1.1

### Patch Changes

- accc4f1: Fix `exclude` config option being declared but never wired up, so patterns like `exclude: ["**/*.test.ts"]` had no effect. Also fix the lefthook `oxfmt` pre-commit hook failing when a commit only touches files ignored by `.oxfmtrc.json` (e.g. `tests/__file_snapshots__`).

## 0.1.0

### Minor Changes

- e679024: Initial release: extract TypeScript input/output types from Valibot schemas.

  vinfer is the Valibot counterpart of [zinfer](https://github.com/toiroakr/zinfer):

  - CLI and library API for turning `v.InferInput` / `v.InferOutput` into standalone type declarations
  - Recognizes both `import * as v from "valibot"` and named imports
  - Preserves `v.brand()` / `v.flavor()` in output types, wherever they appear
  - Emits `v.description()` (and `v.metadata({ description })`) as TSDoc comments
  - Resolves cross-file, re-exported and subpath (`#/*`) schema references
  - Reconstructs recursive schemas from `v.lazy()` and from getter entries TypeScript cannot infer
  - Generates vitest type-equality tests with `--generate-tests`
