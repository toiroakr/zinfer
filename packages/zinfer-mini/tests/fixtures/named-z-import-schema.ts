import { z } from "zod/mini";

export const AuthorSchema = z.object({
  id: z.string().brand<"AuthorId">(),
  email: z.optional(z.email()),
  createdAt: z.iso.datetime(),
});

export const ArticleSchema = z.object({
  title: z.string(),
  author: AuthorSchema,
  reviewers: z.array(AuthorSchema),
});
