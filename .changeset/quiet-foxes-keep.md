---
"zinfer": patch
"vinfer": patch
---

Keep `| null` in generated types when a nullable wrapper is applied to a named schema, such as `AddressSchema.nullable()` or `v.nullable(AddressSchema)`, and `| undefined` for `v.undefinedable(AddressSchema)`. They were previously dropped, leaving only `AddressInput`. In vinfer, `v.record(v.string(), v.nullable(AddressSchema))` now keeps them on the record's values too, and a recursive getter such as `v.array(v.nullable(SelfSchema))` puts `| null` on the elements instead of the array. In zinfer, `.array()` is also no longer dropped after another method, as in `AddressSchema.describe("...").array()`.
