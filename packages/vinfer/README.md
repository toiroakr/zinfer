# vinfer

A tool to extract TypeScript input/output types from [Valibot](https://valibot.dev) schemas.

vinfer is the Valibot counterpart of [zinfer](https://github.com/toiroakr/zinfer).

## Features

- Extract `v.InferInput<T>` / `v.InferOutput<T>` types as text from Valibot schemas
- Accurate type analysis using the TypeScript 7.1 native compiler API
- Non-invasive: does not modify original source files
- Works with both `import * as v from "valibot"` and named imports
- Handles circular references (`v.lazy()`, getter patterns)
- Outputs `v.description()` as TSDoc comments
- Preserves branded and flavored types (`v.brand()`, `v.flavor()`)
- Supports both CLI and library API
- Configuration file support (`vinfer.config.ts`, `package.json`)
- [Content mapper](#content-mapper-typescript-71) for TypeScript 7.1+: import types from `vinfer/types`, with no generated files

## Schema API compatibility

Verified against Valibot 1.5.0, including code-point validations, KSUID,
`values`/`notValues`, schema caching, and synchronous/asynchronous pipes.
Input and output types follow Valibot's inference; `awaitAsync()` unwraps
promise output types instead of preserving a reference to the promise schema.

## TypeScript compiler

Type analysis uses TypeScript 7.1 Beta, installed under the `typescript-native`
package alias independently of your project's `typescript` version. The native
compiler executable for your platform must be installed with optional dependencies
enabled. The CLI and extraction helpers keep source changes in memory and release
compiler resources after each operation.

Generated property and literal-union ordering can differ from previous releases.
Recursive types may retain references to exported source interfaces.
`SchemaDetector` now accepts native TypeScript AST nodes instead of ts-morph nodes;
use the extractor's `getSchemaNames(filePath)` to discover schemas without managing
compiler ASTs.

When supplying a native source file directly, pass its originating synchronous
native project to preserve compiler options such as `paths` and virtual files:

```typescript
const detector = new SchemaDetector(nativeProject);
const source = nativeProject.program.getSourceFile(filePath)!;
const names = detector.getSchemaNames(source);
```

The project must come from the pinned `typescript-native/sync` API. Keep its API
and snapshot alive during detection; the caller retains ownership and disposes
them afterward. Omitting the project uses default compiler options for foreign
source files.

## Installation

```bash
npm install vinfer
```

## Quick Start

### CLI

```bash
# Extract all schemas from a single file
vinfer src/schemas/user.ts

# Process multiple files with glob patterns
vinfer "src/**/*.schema.ts"

# Output to files
vinfer src/schemas.ts --outDir ./types

# Merge into a single type when input/output are identical
vinfer src/schemas.ts --merge-same --suffix Schema
```

### Library API

```typescript
import { extractValibotTypes, extractAllSchemas, extractAndFormat } from "vinfer";

// Extract a single schema
const { input, output } = extractValibotTypes("./schemas.ts", "UserSchema");
console.log(input); // { id: string; name: string; }
console.log(output); // { id: string; name: string; }

// Get formatted output
const formatted = extractAndFormat("./schemas.ts", "UserSchema");
console.log(formatted);

// Extract all schemas from a file
const results = extractAllSchemas("./schemas.ts");
for (const result of results) {
  console.log(`${result.schemaName}: ${result.input}`);
}
```

## CLI Options

```
Usage: vinfer [options] [files...]

Arguments:
  files                      File paths or glob patterns

Options:
  -c, --config <path>               Path to config file
  -p, --project <path>              Path to tsconfig.json
  --schemas <names>                 Comma-separated schema names to extract
  --input-only                      Output only input types
  --output-only                     Output only output types
  --merge-same                      Single type if input===output
  --suffix <suffix>                 Remove suffix from schema names (e.g., 'Schema')
  --input-suffix <suffix>           Suffix for input type names (default: 'Input')
  --output-suffix <suffix>          Suffix for output type names (default: 'Output')
  --map <mappings>                  Custom name mappings (e.g., 'UserSchema:User')
  --outDir <dir>                    Output directory for generated files
  --outFile <file>                  Single output file for all types
  --outPattern <pattern>            Output file naming pattern (e.g., '[name].types.ts')
  -d, --declaration                 Generate .d.ts files
  --dry-run                         Preview without writing files
  --with-descriptions               Include v.description() as TSDoc comments
  --generate-tests                  Generate vitest type equality tests alongside type files
  --inline-type-references [scope]  Inline a plain type that an explicit v.GenericSchema<T> annotation reaches: "project" (default when the flag is set) or "all" (also dependency-declared types)
  --brand-strategy <strategy>       How to represent a .brand()/.flavor() marker in the generated output (default: valibot-import)
  -v, --verbose                     Enable verbose output
  -V, --version                     Output the version number
  -h, --help                        Display help
```

## Configuration File

### vinfer.config.ts

```typescript
import { defineConfig } from "vinfer";

export default defineConfig({
  // Target files
  include: ["src/**/*.schema.ts"],

  // Exclude patterns
  exclude: ["**/*.test.ts"],

  // Path to tsconfig.json
  project: "./tsconfig.json",

  // Schema names to extract (all if not specified)
  schemas: ["UserSchema", "PostSchema"],

  // Output options
  outDir: "./types",
  outFile: "./types/index.ts",
  outPattern: "[name].types.ts",
  declaration: true,

  // Type output options
  inputOnly: false, // Output only input types
  outputOnly: false, // Output only output types
  mergeSame: true, // Merge into single type when input === output

  // Type name options
  suffix: "Schema", // Suffix to remove from schema names
  inputSuffix: "Input", // Suffix for input types
  outputSuffix: "Output", // Suffix for output types

  // Custom mappings
  map: {
    UserSchema: "User",
    PostSchema: "Article",
  },

  // Output v.description() as TSDoc
  withDescriptions: true,

  // Inline a plain type an explicit annotation reaches instead of leaving
  // it as a reference: "project" follows a reference within this project,
  // "all" also follows one into a dependency package. Not set here (the
  // default) leaves every such reference as printed.
  // inlineTypeReferences: "project",

  // How to represent a .brand()/.flavor() marker (default: "valibot-import")
  brandStrategy: "valibot-import",

  // Formats each generated file before it is compared with the file on disk.
  // A file whose formatted content is unchanged is not rewritten, so its
  // mtime stays put. Run the formatter here, not after the tool: a formatter
  // run afterwards rewrites the file on every run.
  // format: (content, filePath) => formatWithMyFormatter(content, filePath),
});
```

A generated file whose content equals the file already on disk is never rewritten; the tool logs `Unchanged: <path>` instead of `Generated: <path>`.

### package.json

```json
{
  "vinfer": {
    "include": ["src/**/*.schema.ts"],
    "outDir": "./types",
    "mergeSame": true,
    "suffix": "Schema"
  }
}
```

Config file resolution order:

1. `vinfer.config.ts`
2. `vinfer.config.mts`
3. `vinfer.config.js`
4. `vinfer.config.mjs`
5. `vinfer` field in `package.json`

`--config <path>` overrides the search. CLI options take precedence over config file settings.

## Content Mapper (TypeScript 7.1+)

vinfer also ships a TypeScript [content mapper](https://www.typescriptlang.org/docs/handbook/content-mappers/implementation.html). It gives you the types the CLI would write without generating any file: import them from `vinfer/types`, and TypeScript asks vinfer for them while it type-checks.

The mapper reads your [configuration file](#configuration-file) by itself: the one next to `tsconfig.json`, or else in a parent directory up to the package root. `include` names the schema files:

```typescript
// vinfer.config.ts
import { defineConfig } from "vinfer";

export default defineConfig({
  include: ["src/**/*.schema.ts"],
  suffix: "Schema",
  mergeSame: true,
});
```

Enable the mapper in `tsconfig.json`:

```jsonc
{
  "compilerOptions": {/* ... */},
  "contentMappers": [{ "package": "vinfer" }],
}
```

Then import the types, always with `import type`, since the module does not exist at runtime:

```typescript
import type { User } from "vinfer/types";
```

Type-check with `tsc --runExternalCode`; without the flag, TypeScript does not start content mappers. Editors start them once you trust the workspace.

### Options

The mapper uses `include`, `exclude`, `schemas`, `inputOnly`, `outputOnly`, `mergeSame`, `suffix`, `inputSuffix`, `outputSuffix`, `map`, `withDescriptions`, `inlineTypeReferences`, and `brandStrategy` from the configuration file, and ignores the settings about writing files. You can also set them in `tsconfig.json`, where they take precedence, or name another configuration file with `config`:

```jsonc
"contentMappers": [{ "package": "vinfer", "options": { "config": "./config/vinfer.config.ts" } }]
```

### Published declarations

Types of a published API have to be part of its declaration files. Add the plugin from `vinfer/rolldown` to a build with [rolldown-plugin-dts](https://github.com/sxzz/rolldown-plugin-dts), which [tsdown](https://tsdown.dev) includes:

```typescript
// tsdown.config.ts
import { defineConfig } from "tsdown";
import { vinferTypes } from "vinfer/rolldown";

export default defineConfig({
  entry: "src/index.ts",
  plugins: [vinferTypes()],
  dts: { tsgo: { runExternalCode: true } },
  deps: { dts: { alwaysBundle: ["vinfer/types"] } },
});
```

The plugin reads the mapper's options from `tsconfig.json`; name another file with `vinferTypes({ tsconfig: "./tsconfig.build.json" })`. tsdown leaves `plugins` out of the declaration build for CommonJS. If `format` includes `"cjs"`, add the plugin this way instead:

```typescript
inputOptions: (options) => ({ ...options, plugins: [options.plugins, vinferTypes()] }),
```

The published package then needs neither vinfer nor a content mapper.

### Cache

Generated types are kept in `node_modules/.cache/vinfer`, so a later type check, editor start or build reuses them until the configuration, a schema, something the schemas import, vinfer or TypeScript changes. With `withDescriptions`, descriptions that depend on anything else, such as an environment variable, are not noticed: set `"cache": false` in the mapper's `options`, or delete the directory.

### Notes

- `vinfer/types` holds the types of all included files, as `--outFile` does, so two files cannot export different schemas of the same name. The mapper reports the two files if they do.
- Each `tsconfig.json` gets its own `vinfer/types`.
- Changes to the configuration file, to schema files and to everything they import are picked up in watch mode and editors once saved, as are new schema files.
- `withDescriptions` runs your schema modules, as it does in the CLI. A description in a JavaScript ES module is read once, so restart the TypeScript server after changing it.
- Declarations that `tsc` emits for a library keep `import ... from "vinfer/types"`, which its consumers cannot resolve. Bundle them as described in [Published declarations](#published-declarations).

## Output Examples

### Basic Output

Input schema:

```typescript
import * as v from "valibot";

export const UserSchema = v.object({
  id: v.pipe(v.string(), v.uuid()),
  name: v.string(),
  age: v.optional(v.number()),
});
```

Output (default):

```typescript
export type UserSchemaInput = {
  id: string;
  name: string;
  age?: number | undefined;
};

export type UserSchemaOutput = {
  id: string;
  name: string;
  age?: number | undefined;
};
```

Output (`--merge-same --suffix Schema`):

```typescript
export type User = {
  id: string;
  name: string;
  age?: number | undefined;
};
```

### With Transforms

Input schema:

```typescript
export const DateSchema = v.object({
  createdAt: v.pipe(
    v.string(),
    v.transform((s) => new Date(s)),
  ),
  count: v.pipe(v.string(), v.transform(Number)),
});
```

Output:

```typescript
export type DateSchemaInput = {
  createdAt: string;
  count: string;
};

export type DateSchemaOutput = {
  createdAt: Date;
  count: number;
};
```

### With Defaults

Valibot's defaults make a key optional on input and always present on output:

```typescript
export const SettingsSchema = v.object({
  theme: v.optional(v.string(), "light"),
});
```

```typescript
export type SettingsSchemaInput = {
  theme?: string | undefined;
};

export type SettingsSchemaOutput = {
  theme: string;
};
```

### With TSDoc Comments (`--with-descriptions`)

Input schema:

```typescript
export const UserSchema = v.pipe(
  v.object({
    id: v.pipe(v.string(), v.uuid(), v.description("Unique user identifier")),
    name: v.pipe(v.string(), v.description("User's display name")),
    email: v.pipe(v.string(), v.email(), v.description("Email address")),
  }),
  v.description("User account information"),
);
```

Output:

```typescript
/**
 * User account information
 */
export type UserSchemaInput = {
  /** Unique user identifier */
  id: string;
  /** User's display name */
  name: string;
  /** Email address */
  email: string;
};
```

The description is read from the last `v.description()` action in the pipe, looking
through wrappers such as `v.optional()`. `v.metadata({ description: "..." })` is
accepted as an alternative spelling.

### Branded and Flavored Types

Input schema:

```typescript
export const UserIdSchema = v.pipe(v.string(), v.brand("UserId"));

export const UserSchema = v.object({
  id: v.pipe(v.string(), v.brand("UserId")),
  tags: v.array(v.pipe(v.string(), v.brand("Tag"))),
  name: v.string(),
});
```

Output:

```typescript
import type { Brand } from "valibot";

export type UserIdSchemaInput = string;

export type UserIdSchemaOutput = string & Brand<"UserId">;

export type UserSchemaInput = {
  id: string;
  tags: string[];
  name: string;
};

export type UserSchemaOutput = {
  id: string & Brand<"UserId">;
  tags: (string & Brand<"Tag">)[];
  name: string;
};
```

`v.brand()` and `v.flavor()` are transformation actions, so they only appear in the
output type - never in the input type. Brands are preserved wherever they occur,
including inside arrays, records, unions and nested objects.

#### `--brand-strategy local-symbol`

By default (`--brand-strategy valibot-import`), a branded/flavored output type imports
`Brand`/`Flavor` from `"valibot"`. Pass `--brand-strategy local-symbol` to avoid that
dependency: the generated file declares a local `unique symbol` once and reuses it for
every brand/flavor it prints, so the output never imports valibot at all.

```typescript
declare const __brand: unique symbol;

export type UserIdSchemaInput = string;

export type UserIdSchemaOutput = string & { readonly [__brand]: "UserId" };
```

`v.flavor()` produces an optional marker property (`{ readonly [__flavor]?: "Tag" }`),
matching Valibot's own looser, structural `Flavor<TName>` shape - unlike `Brand<TName>`,
a flavored value doesn't have to carry the marker to be assignable.

The local-symbol marker is intentionally a different shape from Valibot's own
`Brand`/`Flavor`, so `--brand-strategy local-symbol` cannot be combined with
`--generate-tests` (which asserts full type equality against `v.InferOutput<>`).

**Cross-file limitation**: each generated file declares its own `unique symbol`, so
two same-tag branded types printed into _separate_ output files (e.g. one per input
file under `--outDir`) are not assignable to each other, even though their printed
text looks identical - TypeScript's `unique symbol` ties identity to the declaration,
not the name. `--brand-strategy valibot-import` doesn't have this limitation, since
every file imports the same marker from valibot. A type referenced across generated
files via an `import type` is unaffected either way.

## Circular Reference Support

### v.lazy Pattern (Recommended)

```typescript
export type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [key: string]: JsonValue };

export const JsonValueSchema: v.GenericSchema<JsonValue> = v.lazy(() =>
  v.union([
    v.string(),
    v.number(),
    v.boolean(),
    v.null(),
    v.array(JsonValueSchema),
    v.record(v.string(), JsonValueSchema),
  ]),
);
```

When an explicit type annotation (`v.GenericSchema<T>` / `v.BaseSchema<...>`) is
present, that type is used for the output - and a type name declared in the same file
is rewritten to the generated type name.

### Getter Pattern

```typescript
export const CategorySchema = v.object({
  name: v.string(),
  get subcategories() {
    return v.array(CategorySchema);
  },
});
```

A getter that refers back to its own schema is beyond what TypeScript can infer, so
`v.InferInput<typeof CategorySchema>` is `any`. vinfer reads the getter's AST instead
and reconstructs the real shape:

```typescript
export type CategoryInput = {
  name: string;
  subcategories: CategoryInput[];
};
```

Annotate the schema (as in the `v.lazy` example above) if you also want Valibot's own
inference to work.

Annotating the getter itself lets TypeScript unfold one whole copy of the schema
before it reaches the recursion. That copy is collapsed away, so the generated type
holds the self-reference directly rather than an extra level of the same shape.

### References Through Schemas That Generate No Types

A schema that is not exported gets no generated type of its own, so it is inlined
into whatever references it. The references _it_ holds are kept, at any depth:

```typescript
export const NodeSchema = v.object({ name: v.string() });

// Not exported - no type is generated for it
const GroupSchema = v.object({ members: v.array(NodeSchema) });

export const TreeSchema = v.object({ group: GroupSchema });
```

```typescript
export type TreeInput = {
  group: {
    members: NodeInput[];
  };
};
```

### Recursive Schemas Across Files

A recursive type has no faithful inline form, so a recursive schema imported from
another file is referenced by name and imported from the file that declares its
types:

```typescript
// out/tree.generated.ts
import type { Node } from "./node.generated";

export type Tree = {
  root: Node;
  index: {
    [x: string]: Node;
  };
};
```

This needs the declaring file to be part of the same run and to get an output file of
its own (`--outDir` / `--outPattern`, or `--outFile`, which puts both declarations in
the one file and needs no import). Passing `--schemas` disables this entirely, since
the filter can drop the very declaration a reference would point at - schemas are
inlined instead, run-wide, regardless of which file declares them.

When nothing declares a name for a recursive schema - because it is not exported, or
because its file is not part of the run, or because `--schemas` filtered it out - it is
inlined as far as it can be, with the recursion point kept as the index signature or
array the getter describes instead of collapsing to a bare `any`.

## Library API

### extractValibotTypes

Extracts types from a single schema.

```typescript
import { extractValibotTypes } from "vinfer";

const { input, output } = extractValibotTypes(
  "./schemas.ts",
  "UserSchema",
  "./tsconfig.json", // optional
);
```

### extractAllSchemas

Extracts all schemas from a file.

```typescript
import { extractAllSchemas } from "vinfer";

const results = extractAllSchemas("./schemas.ts");
// results: ExtractResult[]
```

### extractAndFormat

Extracts types and returns them as a formatted string.

```typescript
import { extractAndFormat } from "vinfer";

const formatted = extractAndFormat("./schemas.ts", "UserSchema");
console.log(formatted);
// Output:
// // input
// { id: string; name: string; }
//
// // output
// { id: string; name: string; }
```

### generateTypeDeclarations

Generates TypeScript type declarations from extraction results.

```typescript
import { extractAllSchemas, generateTypeDeclarations } from "vinfer";

const results = extractAllSchemas("./schemas.ts");
const declarations = generateTypeDeclarations(results, {
  nameMapping: {
    removeSuffix: "Schema",
    inputSuffix: "Input",
    outputSuffix: "Output",
  },
  declaration: {
    mergeSame: true,
  },
});

console.log(declarations);
```

### ValibotTypeExtractor Class

For more fine-grained control:

```typescript
import { ValibotTypeExtractor } from "vinfer";

const extractor = new ValibotTypeExtractor("./tsconfig.json");

// Single schema
const result = extractor.extract({
  filePath: "./schemas.ts",
  schemaName: "UserSchema",
});

// All schemas
const allResults = extractor.extractAll("./schemas.ts");

// Multiple specific schemas
const selectedResults = extractor.extractMultiple("./schemas.ts", ["UserSchema", "PostSchema"]);

// Extract by file (includes file path)
const fileResult = extractor.extractFile("./schemas.ts");
// fileResult: { filePath: string; schemas: ExtractResult[] }

// List schema names
const schemaNames = extractor.getSchemaNames("./schemas.ts");
```

## Type Test Generation

vinfer can automatically generate vitest tests that verify the generated types match
`v.InferInput<typeof Schema>` / `v.InferOutput<typeof Schema>`.

### Usage

```bash
# Generate type definitions and tests simultaneously
vinfer "src/schemas/*.ts" --outDir ./types --generate-tests --suffix Schema
# -> ./types/user.types.ts (type definitions)
# -> ./types/user.types.test.ts (tests)

# When outputting to a single file
vinfer "src/schemas/*.ts" --outFile ./types.ts --generate-tests --suffix Schema
# -> ./types.ts (type definitions)
# -> ./types.test.ts (tests)

# Run the tests
vitest run
```

### Example Generated Test

```typescript
import { describe, it, expectTypeOf } from "vitest";
import type * as v from "valibot";

import { UserSchema } from "../schemas/user";
import type { UserInput, UserOutput } from "./user";

describe("Type equality tests", () => {
  describe("user", () => {
    it("UserSchema input matches v.InferInput", () => {
      expectTypeOf<UserInput>().toEqualTypeOf<v.InferInput<typeof UserSchema>>();
    });

    it("UserSchema output matches v.InferOutput", () => {
      expectTypeOf<UserOutput>().toEqualTypeOf<v.InferOutput<typeof UserSchema>>();
    });
  });
});
```

Re-run with `--generate-tests` after modifying schemas to continuously verify type
correctness.

## Supported Valibot Features

- Primitives: `v.string()`, `v.number()`, `v.boolean()`, `v.date()`, `v.bigint()`, etc.
- Objects: `v.object()`, `v.strictObject()`, `v.looseObject()`, `v.objectWithRest()`
- Arrays and tuples: `v.array()`, `v.tuple()`, `v.tupleWithRest()`, `v.looseTuple()`, `v.strictTuple()`
- Collections: `v.record()`, `v.map()`, `v.set()`
- Unions: `v.union()`, `v.variant()`
- Intersections: `v.intersect()`
- Literals and enums: `v.literal()`, `v.picklist()`, `v.enum()`
- Wrappers: `v.optional()`, `v.exactOptional()`, `v.nullable()`, `v.nullish()`, `v.undefinedable()`, `v.nonOptional()`, `v.nonNullish()`
- Defaults and fallbacks: `v.optional(schema, value)`, `v.fallback()`
- Pipelines: `v.pipe()` with validation, transformation and metadata actions
- Utilities: `v.partial()`, `v.required()`, `v.pick()`, `v.omit()`, `v.keyof()`
- Async schemas: `v.objectAsync()`, `v.arrayAsync()`, `v.pipeAsync()`, `v.optionalAsync()`, ...
- Circular references: `v.lazy()`, getter patterns
- Descriptions: `v.description()`, `v.metadata({ description })`
- Branded types: `v.brand()`, `v.flavor()`
- Imported schemas: relative imports and subpath imports (package.json `imports` field, including the `#/*` form)

### Known type differences

The generated types describe the same values as Valibot's inference, but a few are
printed differently on purpose:

| Case                                     | Valibot infers                   | vinfer generates                                    |
| ---------------------------------------- | -------------------------------- | --------------------------------------------------- |
| `v.intersect([A, B])`                    | `A & B`                          | a single flattened object                           |
| `v.looseObject()` / `v.objectWithRest()` | `entries & { [key: string]: … }` | the index signature inside the object               |
| `v.enum(SomeEnum)`                       | the enum's member types          | the underlying literals, so the output stands alone |

## Inlining Type References (`--inline-type-references`)

When a schema carries an explicit `v.GenericSchema<T>` annotation and `T` reaches a plain (non-Valibot) `type`/`interface`/`enum` declared in another file, TypeScript prints an `import("...").Name` reference to it rather than expanding it - there is nothing else visible to print from that location. By default vinfer keeps that reference (rewritten to resolve correctly from wherever the output is written). Setting `--inline-type-references` replaces it with the referenced type's own structure instead, recursively, so the generated output carries no dependency on the original file layout - useful when generated files are moved, published, or read outside the project that declares those types.

The flag takes a scope, defaulting to `project` when given with no value:

- `--inline-type-references` / `--inline-type-references=project` - follows a reference into another file of this project.
- `--inline-type-references=all` - also follows a reference into a plain type declared in a **dependency package**, resolved through TypeScript's own module resolution (not filesystem probing).

```typescript
// field.types.ts
export type FieldType = "uuid" | "string" | "number" | "boolean";
export type FieldOutput = { type: FieldType; fields?: Record<string, FieldOutput> };

// field.schema.ts
import * as v from "valibot";
import type { FieldOutput } from "./field.types";

export const FieldSchema: v.GenericSchema<FieldOutput> = v.lazy(() =>
  v.object({
    type: v.picklist(["uuid", "string", "number", "boolean"]),
    fields: v.optional(v.record(v.string(), FieldSchema)),
  }),
);
```

Without the flag, `FieldType` is referenced:

```typescript
export type FieldOutput = {
  type: import("./field.types").FieldType;
  fields?: Record<string, FieldOutput>;
};
```

With `--inline-type-references`, it's expanded in place:

```typescript
export type FieldOutput = {
  type: "uuid" | "string" | "number" | "boolean";
  fields?: Record<string, FieldOutput>;
};
```

The expansion follows references across as many files as needed. A reference that would recurse into itself - directly, or by cycling back through another file - is left as an `import(...)` at the point it would repeat; everything outside the cycle is still fully expanded. A same-file type that isn't exported has no importable name to fall back to, so a cycle through one is left as a bare (unresolved) identifier - the same known limitation as a non-exported local explicit-annotation type. Namespace imports (`import * as ns`), default-imported types, and generic instantiations (`import("...").Foo<Bar>`) aren't expanded either; each is left as the reference vinfer would otherwise print.

A reference through a **bare package specifier** (`import("some-lib").Foo`, as opposed to a relative path within the project) is left as a reference under `project` scope, same as any other unexpanded case above - but expanded under `all` scope, as long as it actually resolves to a file (a `declare module "some-lib" { ... }` ambient module with no backing file does not, and is left as a reference under either scope). This is what lets a type declared in a **devDependency** be inlined: without it, the generated output keeps `import("some-lib").Foo`, which resolves inside this project but not for a consumer who installs the published package without that dev-only dependency. `all` scope exposes that dependency's own type structure in the generated output, so weigh that against the output-size and encapsulation cost before turning it on for a published package. Resolution is identity-based - "does this specifier resolve to a real file" - not name-based, so a package typed via a separate `@types/*` package is expanded the same as one that ships its own types; only an ambient module with no backing file at all is exempt.

This only applies to a plain type reached through an explicit `v.GenericSchema<T>` annotation - a Valibot schema imported from another file is unaffected, and continues to be referenced by its own generated type name or inlined as already described elsewhere in this document.

## Subpath Imports

Schemas imported via the package.json
[`imports`](https://nodejs.org/api/packages.html#subpath-imports) field are resolved
automatically, including the `#/*` wildcard form supported by TypeScript 6 / Node 26.

```json
// package.json
{
  "imports": {
    "#/*": "./src/*"
  }
}
```

```typescript
// src/user.ts
import * as v from "valibot";
import { AddressSchema } from "#/address.js";

export const UserSchema = v.object({
  name: v.string(),
  address: AddressSchema,
});
```

The imported `AddressSchema` is resolved through the nearest package.json `imports`
map (wildcard, exact, and conditional targets are all supported) so that its type is
inlined into the generated output.

## License

MIT

## Upstream API compatibility checks

Contributors can run `pnpm test:api` from the monorepo root to detect upstream API
additions and removals during dependency updates. See the [API review gate](../core/api-coverage/README.md)
for the review, fixture, and baseline-update procedure.
