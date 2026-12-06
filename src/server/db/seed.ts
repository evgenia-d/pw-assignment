import "server-only";
import { z } from "zod";
import { promptTextSchema } from "@/contract/prompts";
import { insertEntity } from "@/server/projects/entities";
import { type Db, transaction } from "./client";
import { evidenceUrls, projects, prompts } from "./schema";

const httpsUrl = z.url({ protocol: /^https$/ });

const seedConfigSchema = z.object({
  project: z.object({ name: z.string().trim().min(1), websiteUrl: httpsUrl, domain: z.string().trim().min(1) }),
  competitors: z.array(z.object({ name: z.string().trim().min(1), domain: z.string().trim().min(1).nullable() })),
  // Same rules as prompts entered in the UI: trimmed, 10–500 chars, unique per project.
  prompts: z
    .array(promptTextSchema)
    .refine((list) => new Set(list).size === list.length, "duplicate prompt"),
  evidenceUrls: z.array(httpsUrl).refine((list) => new Set(list).size === list.length, "duplicate URL"),
});

export type SeedConfig = z.infer<typeof seedConfigSchema>;

export function parseSeedConfig(input: unknown): SeedConfig {
  return seedConfigSchema.parse(input);
}

/**
 * Inserts the seed project (brand, competitors with derived aliases, prompts, evidence pages)
 * when the database has no project yet. The emptiness check and the inserts share one
 * BEGIN IMMEDIATE transaction, so two starting processes can't both seed.
 * Returns whether it seeded.
 */
export function seedIfEmpty(db: Db, config: SeedConfig, now: string): boolean {
  return transaction(db, (tx) => {
    if (tx.select({ id: projects.id }).from(projects).limit(1).get()) return false;

    const project = tx
      .insert(projects)
      .values({ ...config.project, createdAt: now, configChangedAt: now })
      .returning({ id: projects.id })
      .get();

    const all = [
      { kind: "brand" as const, name: config.project.name, domain: config.project.domain },
      ...config.competitors.map((c) => ({ kind: "competitor" as const, ...c })),
    ];
    all.forEach((entity, position) => {
      insertEntity(tx, project.id, { ...entity, otherNames: [], position }, now);
    });

    config.prompts.forEach((text, position) => {
      tx.insert(prompts).values({ projectId: project.id, text, position, createdAt: now, updatedAt: now }).run();
    });
    config.evidenceUrls.forEach((url, position) => {
      tx.insert(evidenceUrls).values({ projectId: project.id, url, position, createdAt: now }).run();
    });
    return true;
  });
}
