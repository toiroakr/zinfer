---
"zinfer": patch
"zinfer-mini": patch
"vinfer": patch
---

Keep the content mapper's types in `node_modules/.cache`, so type checks after the first do not generate them again, and add a Rolldown plugin (`zinferTypes` from `zinfer/rolldown`, `zinferMiniTypes` from `zinfer-mini/rolldown`, `vinferTypes` from `vinfer/rolldown`) that puts the types of `zinfer/types` into bundled declarations. Schemas can also take types from `#` imports of their `package.json`.
