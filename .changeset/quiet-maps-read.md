---
"zinfer": patch
"zinfer-mini": patch
"vinfer": patch
---

Add a TypeScript 7.1 content mapper. With `"contentMappers": [{ "package": "zinfer" }]` in `tsconfig.json`, a `.zinfer` file (`.zinfer-mini`, `.vinfer`) that re-exports schema modules can be imported for their input/output types, with no generated files.
