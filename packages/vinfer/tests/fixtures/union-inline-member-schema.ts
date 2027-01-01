import * as v from "valibot";

export const CatSchema = v.object({ kind: v.literal("cat"), indoor: v.boolean() });

export const DogSchema = v.object({ kind: v.literal("dog"), breed: v.string() });

const BirdSchema = v.object({ kind: v.literal("bird") });

export const TrailingInlineSchema = v.union([CatSchema, DogSchema, v.string()]);

export const LeadingInlineSchema = v.union([v.literal("none"), CatSchema, v.number(), DogSchema]);

export const NullMemberSchema = v.union([CatSchema, v.null()]);

export const WrappedMemberSchema = v.union([CatSchema, v.undefinedable(DogSchema)]);

export const CollectionMemberSchema = v.union([DogSchema, v.nullable(v.array(CatSchema))]);

export const TransformedMemberSchema = v.union([
  CatSchema,
  v.pipe(
    v.string(),
    v.transform((value) => value.length),
  ),
]);

export const FunctionMemberSchema = v.union([
  v.custom<() => string>((value) => typeof value === "function"),
  CatSchema,
]);

export const InlineObjectMemberSchema = v.variant("kind", [
  CatSchema,
  v.object({ kind: v.literal("pack"), leader: DogSchema }),
]);

export const LocalMemberSchema = v.union([CatSchema, BirdSchema, v.string()]);

const commonMembers = [v.string(), v.number()] as const;

export const SpreadMemberSchema = v.union([CatSchema, ...commonMembers]);

export const HolderSchema = v.object({ value: TrailingInlineSchema });

export const DescribedUnionSchema = v.pipe(
  v.union([CatSchema, v.string()]),
  v.description("Described"),
);
