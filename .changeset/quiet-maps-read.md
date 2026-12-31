---
"zinfer": patch
"zinfer-mini": patch
"vinfer": patch
---

Add a TypeScript 7.1 content mapper. With `"contentMappers": [{ "package": "zinfer" }]` in `tsconfig.json`, `import type { User } from "zinfer/types"` (`zinfer-mini/types`, `vinfer/types`) gives the types of the schemas that the configuration file includes, with no generated files.
