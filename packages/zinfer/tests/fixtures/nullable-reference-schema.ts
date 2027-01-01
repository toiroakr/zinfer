import { z } from "zod";

export const AddressSchema = z.object({
  city: z.string(),
  floor: z.number().default(1),
});

export const ContactSchema = z.union([
  z.object({ kind: z.literal("email"), email: z.string() }),
  z.object({ kind: z.literal("phone"), phone: z.string() }),
]);

const ProfileSchema = z.object({
  home: AddressSchema,
  work: AddressSchema.nullable(),
});

const NullableProfileSchema = z.object({ home: AddressSchema }).nullable();

export const NullableCodeSchema = z.string().nullable();

export const NullableReferenceSchema = z.object({
  plain: AddressSchema,
  optional: AddressSchema.optional(),
  nullable: AddressSchema.nullable(),
  nullish: AddressSchema.nullish(),
  optionalNullable: AddressSchema.nullable().optional(),
  nullableOptional: AddressSchema.optional().nullable(),
  describedNullable: AddressSchema.nullable().describe("Described"),
  functionNullable: z.nullable(AddressSchema),
  nullableArray: z.array(AddressSchema).nullable(),
  nullableMethodArray: AddressSchema.array().nullable(),
  nullableReadonlyArray: z.array(AddressSchema).readonly().nullable(),
  nullableRecord: z.record(z.string(), AddressSchema).nullable(),
  arrayOfNullable: z.array(AddressSchema.nullable()),
  methodArrayOfNullable: AddressSchema.nullable().array(),
  describedMethodArray: AddressSchema.describe("Described").array(),
  nestedMethodArray: AddressSchema.array().array(),
  recordOfNullable: z.record(z.string(), AddressSchema.nullable()),
  nullableUnion: ContactSchema.nullable(),
  nullableLocal: ProfileSchema.nullable(),
  alreadyNullableLocal: NullableProfileSchema.nullable(),
  code: NullableCodeSchema,
  nullableCode: NullableCodeSchema.nullable(),
  nullableCodeRecord: z.record(z.string(), NullableCodeSchema).nullable(),
});

/** The same field name is nullable at one level and not at another. */
export const SameFieldNameSchema = z.object({
  shipping: z.object({ address: AddressSchema }),
  address: AddressSchema.nullable(),
});

export const NoLongerNullableSchema = z
  .object({ address: AddressSchema.nullable(), note: z.string() })
  .extend({ address: AddressSchema });

export const BecomesNullableSchema = z
  .object({ address: AddressSchema, note: z.string() })
  .extend({ address: AddressSchema.nullable() });

export const VariantSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("draft"), address: AddressSchema.nullable() }),
  z.object({ type: z.literal("sent"), address: AddressSchema }),
]);
