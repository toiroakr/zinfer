# zinfer-mini

## 0.2.10

### Patch Changes

- e4dd9de: fix(deps): update dependency glob to ^15.0.12
- 7ca5ca9: fix(deps): update dependency glob to ^15.0.14
- 0db0452: fix(deps): update dependency glob to ^15.0.15

## 0.2.9

### Patch Changes

- d2c4961: Keep every member of a union that mixes exported schemas with members written inline. `z.union([CatSchema, DogSchema, z.string()])` was previously generated as `CatInput | DogInput`, without `string`.
- c0aa329: Add a TypeScript 7.1 content mapper. With `"contentMappers": [{ "package": "zinfer" }]` in `tsconfig.json`, `import type { User } from "zinfer/types"` (`zinfer-mini/types`, `vinfer/types`) gives the types of the schemas that the configuration file includes, with no generated files.
- 1308ac2: Keep the content mapper's types in `node_modules/.cache`, so type checks after the first do not generate them again, and add a Rolldown plugin (`zinferTypes` from `zinfer/rolldown`, `zinferMiniTypes` from `zinfer-mini/rolldown`, `vinferTypes` from `vinfer/rolldown`) that puts the types of `zinfer/types` into bundled declarations. Schemas can also take types from `#` imports of their `package.json`.

## 0.2.8

### Patch Changes

- fcdd94d: Detect schemas in files that import the zod/mini namespace with `import { z } from "zod/mini"` (or an alias such as `import { z as zm }`), which were previously reported as having no zod/mini schemas.
- e5b88d2: Keep `| null` in generated types when `z.nullable(...)` or `z.nullish(...)` wraps a named schema, such as `z.nullable(AddressSchema)`. It was previously dropped, leaving only `AddressInput`.
- cc3ea5f: fix(deps): update dependency glob to ^15.0.3
- 95637a8: fix(deps): update dependency glob to ^15.0.5
- 9bc34b1: fix(deps): update dependency glob to ^15.0.7
- 0418694: chore(deps): update typescript to v7.1.2
- e9e2a45: fix(deps): update dependency glob to ^15.0.8
- 85fa857: fix(deps): update dependency glob to ^15.0.9
- 90d4689: fix(deps): update dependency glob to ^15.0.10
- a0325e2: fix(deps): update dependency glob to ^15.0.11

## 0.2.7

### Patch Changes

- 398bebb: fix(deps): update dependency glob to ^15.0.2

## 0.2.6

### Patch Changes

- 488e62e: Preserve literal placeholder tokens in output filenames, ignore inherited properties in custom type-name mappings, and honor CLI mappings for prototype-like schema names.

## 0.2.5

### Patch Changes

- e4c6a72: fix(deps): update dependency glob to ^15.0.0

## 0.2.4

### Patch Changes

- a3c3771: feat: a generated file whose content equals the file already on disk is no longer rewritten, so its mtime stays put (the log line reads `Unchanged:` instead of `Generated:`). A new `format` config option, `(content, filePath) => string | Promise<string>`, formats each generated file before that comparison, so a project's formatter no longer has to run afterwards and rewrite every file.

## 0.2.3

### Patch Changes

- 9ab013c: fix(deps): remove the unused `typescript` peer dependency. The packages analyze types through the bundled `typescript-native`, so the project's own `typescript` is not required.
- 5aa38b3: fix(deps): update dependency glob to ^14.0.4
- 3207bb4: fix(deps): update dependency commander to ^15.1.0

## 0.2.2

### Patch Changes

- 22cf8fb: fix(deps): update dependency glob to v14

## 0.2.1

### Patch Changes

- 22f8aff: Speed up generation on the native TypeScript compiler. Adding and removing the temporary types used to read each schema's type, and adding a file whose text the program has already loaded unchanged from disk, no longer rebuild the whole native program; the program is updated in place instead. Generating the 14 schema files of `tailor-platform/sdk`'s `packages/sdk` now takes about 2.2s of wall time and 4.8s of CPU time, against about 4.2s and 6.9s with zinfer 0.4.7 and about 8-12s and 29s with 0.5.0.

## 0.2.0

### Minor Changes

- ccc1d8b: Use TypeScript 7.1 Beta's native compiler API for schema detection, module resolution, and input/output type extraction. The compiler is installed under the `typescript-native` alias so consumers can keep their existing TypeScript version. ts-morph is no longer a runtime dependency. Development type checks and generated-code tests use the same compiler's CLI, replacing `@typescript/native-preview`.

  Generated property and literal-union ordering can change, and recursive declarations may reference exported source interfaces. `SchemaDetector` accepts native TypeScript AST nodes; callers using ts-morph should use the extractor's `getSchemaNames(filePath)` instead.

  Pass the originating synchronous native project to `new SchemaDetector(project)` when supplying native ASTs directly to preserve compiler options and virtual dependencies. The caller retains ownership of the API and snapshot.

  Direct schema detection reuses one owned compiler session for all type queries in a detection pass and releases it afterward.

## 0.1.5

### Patch Changes

- c86bac8: Support the Zod Mini `currencyCode` string format schema.

  Detect standalone `z.properties(shape)` correctly across its supported peer range: a schema on Zod Mini 4.6.0-4.6.2, and a check (supported inside `.check(...z.properties(...))`, not as a standalone schema declaration) on 4.6.3+.

## 0.1.4

### Patch Changes

- 2dabc2d: Switch the build tool from tsup + dts-bundle-generator to tsdown. No public API change; published file names and extensions (`dist/index.js`, `dist/index.d.ts`, `dist/cli.js`) are unchanged, though internal chunk hashes and one internally re-exported type name differ slightly due to the different bundler.
- fcb754d: Support current Zod Mini schema APIs (including function schemas returned by apply) and nested iso/coerce namespaces, preserve recursive JSON types, and retain symbol-key identity.

## 0.1.3

### Patch Changes

- 023f777: Fix a non-exported, same-file self-recursive schema (`z.lazy()`/`v.lazy()` with an explicit `z.ZodType<T>`/`v.GenericSchema<T>` annotation, or a self-referencing getter) reached only inline through another exported schema being widened to `any` at its own recursion point, and at every _other_ reference to it, instead of keeping full type information.

  #518/#520 fixed the crash this caused by widening the recursion point to `any` as a stopgap - a real loss of type information not just at the schema's own recursion point, but at every other place the schema is referenced from. Such a schema is now promoted to its own non-exported local type declaration in the generated output file - the same treatment an exported schema already gets, minus the `export` keyword - so its recursion point, and every reference to it, point at that declaration instead of collapsing to `any`. Two promoted locals whose generated names would otherwise collide are disambiguated with a numeric suffix.

  A non-exported schema reached across files (its explicit annotation naming a type declared in another file, or imported from a file with no generated types of its own) still widens its recursion point to `any` - that stopgap is unchanged.

  Fixes #527

## 0.1.2

### Patch Changes

- c9b0522: Fix a schema promoted to a real generation target and typed with an explicit annotation against a type the tool itself previously generated (the standard pattern for a recursive schema) printing redundant `import("./output-file").Sibling` qualifiers for _other_ schemas that this same run also declares in that very output file, instead of bare `Sibling` references.

  TypeScript's printer only reaches for `import("...")` because the field's printing location can't see the sibling identifier locally - not because the type truly lives elsewhere. `relativizeImportPaths` now collapses a qualifier once it resolves to the output file's own path, matching every other same-file reference already printed without one (fixes #519).

  Also backfills zinfer-mini's dedicated `relativizeImportPaths` test coverage, which it had none of (only vinfer had a unit-test file for this function before).

## 0.1.1

### Patch Changes

- 6c3d649: Fix the non-exported variant of #455: a recursive schema (`z.lazy()`/`v.lazy()`) with an explicit `z.ZodType<T>`/`v.GenericSchema<T>` annotation, reached only inline through another exported schema (not exported itself), still printed an unresolved bare identifier at its recursion point - just a different, synthesized name (`<schema>Input`/`<schema>Output`) instead of the annotation's literal name.

  #455's fix rewrote the recursion point to the schema's own generated `<schema>Input`/`<schema>Output` name, but that name is only declared when the schema is exported (or imported from elsewhere) - the type-printer emits no declaration for a schema that is neither. A non-exported schema reached only inline through another schema traded one undeclared identifier for another. The recursion point now widens to `any` instead when the schema itself won't get a declaration, the same "no name to point at" fallback a getter-based self-reference with no declared name already falls back to.

  Fixes #518

- 3f4d837: Fix the getter-based counterpart of the previous fix: a recursive schema built with a self-referencing getter (no explicit type annotation) that is itself not exported and reached only inline through another exported schema still printed an undeclared `<schema>Input`/`<schema>Output` self-reference at its recursion point when inlined into the referencing schema.

  zinfer already had this fallback for a cross-file _imported_ schema that gets no generated types (widening the recursion point to `any` while keeping the shape the getter describes), but not for a _same-file_ one. `zinfer` and `zinfer-mini` now carry the `approximation`/`inlinableForm` mechanism vinfer already had for this case: the schema's own raw self-reference stays intact (still needed internally for union-composition and cycle detection), while a referencing schema inlines the separately-tracked, widened, type-checkable form instead.

  Also backfills zinfer-mini's test coverage for the original exported cross-file recursive explicit-annotation case (#455), which it inherited at creation with no dedicated test.

## 0.1.0

### Minor Changes

- a019d6a: Add `zinfer-mini`, a new package that extracts TypeScript input/output types from [zod/mini](https://zod.dev/api?id=zod-mini) schemas.

  zod/mini composes schemas through top-level functions (`z.object({...})`, `z.optional(schema)`, `z.pick(schema, mask)`) rather than zinfer's method-chain style (`z.object({...}).optional()`), and commonly uses named imports rather than a namespace import (tree-shaking a bundle down is the whole point of zod/mini) - both of which `zinfer`'s source-text-pattern detector can't recognize. `zinfer-mini` is a sibling package built around an AST-based binding resolver (recognizing both `import * as z from "zod/mini"` and `import { object, string } from "zod/mini"`, across the `zod/mini`/`zod/v4/mini`/`zod/v4-mini` specifiers, as well as the standalone [`@zod/mini`](https://www.npmjs.com/package/@zod/mini) package some projects install instead) instead, while reusing zinfer's `z.input<>`/`z.output<>`-based extraction engine, since zod/mini shares the same underlying type utilities and `BRAND` marker as classic zod.

  v1 covers zod/mini's primitives, `object`/`strictObject`/`looseObject`, `array`/`tuple`/`record`/`map`/`set`, `union`/`discriminatedUnion`/`intersection`, the `optional`/`nullable`/`nullish`/`exactOptional`/`nonoptional`/`readonly` wrappers, the schema-first-argument object operations (`pick`/`omit`/`partial`/`required`/`extend`/`safeExtend`/`merge`/`catchall`/`keyof`), `_default`/`prefault`/`catch`, `lazy`/getter-based recursion (with an explicit `z.ZodMiniType<T>` annotation - see the package README's "Known limitations"), and descriptions set via `.check(z.describe(...))`/`z.meta(...)`/`.register(z.globalRegistry, {...})` (read from zod's shared `globalRegistry` at runtime, since `ZodMiniType` has no `.meta()` instance method). `z.pipe(a, b)`, `codec`, `stringbool`, `json`, and function schemas aren't analyzed yet.

  The peerDependencies floor is `zod@>=4.3.0`, not zod v4's own 4.0.0: earlier 4.x releases were still missing `describe`/`promise`/`exactOptional` from zod/mini's top-level exports, verified against each 4.x.0 release.
