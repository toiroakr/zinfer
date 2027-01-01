---
"zinfer-mini": patch
---

Keep `| null` in generated types when `z.nullable(...)` or `z.nullish(...)` wraps a named schema, such as `z.nullable(AddressSchema)`. It was previously dropped, leaving only `AddressInput`.
