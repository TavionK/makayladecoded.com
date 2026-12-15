import { defineCollection, z } from "astro:content";
import { glob } from "astro/loaders";

const photo = z.object({
  src: z.string().optional(), // empty = render PhotoPlaceholder
  alt: z.string(),
  caption: z.string().optional(),
  aspect: z.enum(["16/9", "3/2", "4/5", "1/1"]).default("3/2"),
  day: z.number().optional(),
});

const trips = defineCollection({
  loader: glob({ pattern: "**/*.md", base: "./src/content/trips" }),
  schema: z.object({
    title: z.string(),
    start: z.coerce.date(),
    end: z.coerce.date(),
    datesTbd: z.boolean().default(false),
    hook: z.string().optional(),
    cover: photo,
    stops: z
      .array(
        z.object({
          city: z.string(),
          country: z.string(),
          lat: z.number(),
          lng: z.number(),
          stayed: z.string().optional(),
          body: z.string().optional(),
          photos: z.array(photo).default([]),
        })
      )
      .default([]),
    placeholder: z.boolean().default(false),
    draft: z.boolean().default(false),
  }),
});

export const collections = { trips };
