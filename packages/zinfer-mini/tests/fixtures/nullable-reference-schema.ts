import * as z from "zod/mini";

export const AddressSchema = z.object({
  city: z.string(),
  floor: z._default(z.number(), 1),
});

export const ContactSchema = z.union([
  z.object({ kind: z.literal("email"), email: z.string() }),
  z.object({ kind: z.literal("phone"), phone: z.string() }),
]);

const ProfileSchema = z.object({
  home: AddressSchema,
  work: z.nullable(AddressSchema),
});

const NullableProfileSchema = z.nullable(z.object({ home: AddressSchema }));

export const NullableCodeSchema = z.nullable(z.string());

export const NullableReferenceSchema = z.object({
  plain: AddressSchema,
  optional: z.optional(AddressSchema),
  nullable: z.nullable(AddressSchema),
  nullish: z.nullish(AddressSchema),
  optionalNullable: z.optional(z.nullable(AddressSchema)),
  nullableArray: z.nullable(z.array(AddressSchema)),
  nullableReadonlyArray: z.nullable(z.readonly(z.array(AddressSchema))),
  nullableRecord: z.nullable(z.record(z.string(), AddressSchema)),
  arrayOfNullable: z.array(z.nullable(AddressSchema)),
  nullableUnion: z.nullable(ContactSchema),
  nullableLocal: z.nullable(ProfileSchema),
  alreadyNullableLocal: z.nullable(NullableProfileSchema),
  code: NullableCodeSchema,
  nullableCode: z.nullable(NullableCodeSchema),
  nullableCodeRecord: z.nullable(z.record(z.string(), NullableCodeSchema)),
});

/** The same field name is nullable at one level and not at another. */
export const SameFieldNameSchema = z.object({
  shipping: z.object({ address: AddressSchema }),
  address: z.nullable(AddressSchema),
});

export const NoLongerNullableSchema = z.extend(
  z.object({ address: z.nullable(AddressSchema), note: z.string() }),
  { address: AddressSchema },
);

export const BecomesNullableSchema = z.extend(
  z.object({ address: AddressSchema, note: z.string() }),
  { address: z.nullable(AddressSchema) },
);

export const VariantSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("draft"), address: z.nullable(AddressSchema) }),
  z.object({ type: z.literal("sent"), address: AddressSchema }),
]);
