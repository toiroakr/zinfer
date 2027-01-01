import * as z from "zod/mini";

export const CatSchema = z.object({ kind: z.literal("cat"), indoor: z.boolean() });

export const DogSchema = z.object({ kind: z.literal("dog"), breed: z.string() });

const BirdSchema = z.object({ kind: z.literal("bird") });

export const TrailingInlineSchema = z.union([CatSchema, DogSchema, z.string()]);

export const LeadingInlineSchema = z.union([z.literal("none"), CatSchema, z.number(), DogSchema]);

export const NullMemberSchema = z.union([CatSchema, z.null()]);

export const WrappedMemberSchema = z.union([CatSchema, z.optional(DogSchema)]);

export const CollectionMemberSchema = z.union([DogSchema, z.nullable(z.array(CatSchema))]);

export const TransformedMemberSchema = z.union([
  CatSchema,
  z.pipe(
    z.string(),
    z.transform((value) => value.length),
  ),
]);

export const FunctionMemberSchema = z.union([
  z.custom<() => string>((value) => typeof value === "function"),
  CatSchema,
]);

export const InlineObjectMemberSchema = z.discriminatedUnion("kind", [
  CatSchema,
  z.object({ kind: z.literal("pack"), leader: DogSchema }),
]);

export const LocalMemberSchema = z.union([CatSchema, BirdSchema, z.string()]);

const commonMembers = [z.string(), z.number()] as const;

export const SpreadMemberSchema = z.union([CatSchema, ...commonMembers]);

export const HolderSchema = z.object({ value: TrailingInlineSchema });
