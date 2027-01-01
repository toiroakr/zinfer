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
});
