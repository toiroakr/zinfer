---
"zinfer": patch
"vinfer": patch
"zinfer-mini": patch
---

Keep every member of a union that mixes exported schemas with members written inline. `z.union([CatSchema, DogSchema, z.string()])` was previously generated as `CatInput | DogInput`, without `string`.
