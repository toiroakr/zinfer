import * as v from "valibot";

export const AddressSchema = v.object({
  city: v.string(),
  floor: v.optional(v.number(), 1),
});

export const ContactSchema = v.union([
  v.object({ kind: v.literal("email"), email: v.string() }),
  v.object({ kind: v.literal("phone"), phone: v.string() }),
]);

const ProfileSchema = v.object({
  home: AddressSchema,
  work: v.nullable(AddressSchema),
});

const NullableProfileSchema = v.nullable(v.object({ home: AddressSchema }));

export const NullableCodeSchema = v.nullable(v.string());

export const NullableReferenceSchema = v.object({
  plain: AddressSchema,
  optional: v.optional(AddressSchema),
  nullable: v.nullable(AddressSchema),
  nullish: v.nullish(AddressSchema),
  optionalNullable: v.optional(v.nullable(AddressSchema)),
  undefinedable: v.undefinedable(AddressSchema),
  nullableUndefinedable: v.nullable(v.undefinedable(AddressSchema)),
  exactOptionalUndefinedable: v.exactOptional(v.undefinedable(AddressSchema)),
  pipedNullable: v.pipe(v.nullable(AddressSchema), v.description("Described")),
  nullableArray: v.nullable(v.array(AddressSchema)),
  undefinedableArray: v.undefinedable(v.array(AddressSchema)),
  nullableReadonlyArray: v.nullable(v.pipe(v.array(AddressSchema), v.readonly())),
  nullableRecord: v.nullable(v.record(v.string(), AddressSchema)),
  arrayOfNullable: v.array(v.nullable(AddressSchema)),
  recordOfNullable: v.record(v.string(), v.nullable(AddressSchema)),
  recordOfUndefinedable: v.record(v.string(), v.undefinedable(AddressSchema)),
  nullableUnion: v.nullable(ContactSchema),
  nullableLocal: v.nullable(ProfileSchema),
  alreadyNullableLocal: v.nullable(NullableProfileSchema),
  code: NullableCodeSchema,
  nullableCode: v.nullable(NullableCodeSchema),
  nullableCodeRecord: v.nullable(v.record(v.string(), NullableCodeSchema)),
});

/** The same field name is nullable at one level and not at another. */
export const SameFieldNameSchema = v.object({
  shipping: v.object({ address: AddressSchema }),
  address: v.nullable(AddressSchema),
});

export const VariantSchema = v.variant("type", [
  v.object({ type: v.literal("draft"), address: v.nullable(AddressSchema) }),
  v.object({ type: v.literal("sent"), address: AddressSchema }),
]);
