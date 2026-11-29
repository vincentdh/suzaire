import { index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core"

import type { EventData, EventKind } from "./constants.ts"

// Drizzle schema (D1 / SQLite). Shared by Next.js and the MCP server:
// relative imports with .ts, erasable TypeScript only.
// Property names are the column names (snake_case) so rows match the `Offer` type.

export const offers = sqliteTable(
  "offers",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    /** Owner. Every query filters on it. */
    user_id: text("user_id").notNull(),
    employer: text("employer").notNull(),
    title: text("title").notNull().default(""),
    url: text("url"),
    source: text("source"),
    language: text("language", { enum: ["fr", "en"] }),
    location: text("location"),
    work_mode: text("work_mode", { enum: ["remote", "hybrid", "onsite"] }),
    job_type: text("job_type"),
    salary_min: integer("salary_min"),
    salary_max: integer("salary_max"),
    status: text("status").notNull().default("new"),
    seen_at: text("seen_at"),
    updated_at: text("updated_at").notNull(),
    folder: text("folder"),
    notes: text("notes").notNull().default(""),
    blocker: text("blocker"),
    sent_at: text("sent_at"),
  },
  (t) => [index("offers_user_status").on(t.user_id, t.status)]
)

export const offerEvents = sqliteTable(
  "offer_events",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    offer_id: integer("offer_id")
      .notNull()
      .references(() => offers.id, { onDelete: "cascade" }),
    at: text("at").notNull(),
    kind: text("kind").$type<EventKind>().notNull(),
    /** Structured payload; its shape depends on `kind` (see `EventPayload`). */
    data: text("data", { mode: "json" }).$type<EventData>().notNull(),
    actor: text("actor", { enum: ["human", "ai"] }),
  },
  (t) => [index("offer_events_offer").on(t.offer_id)]
)

/**
 * Documents attached to an offer (metadata; the content is in R2 under `r2_key`).
 * One document per (offer, kind): a new cover letter replaces the old one.
 */
export const documents = sqliteTable(
  "documents",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    /** Owner. Every query filters on it. */
    user_id: text("user_id").notNull(),
    offer_id: integer("offer_id")
      .notNull()
      .references(() => offers.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: ["cover_letter"] }).notNull(),
    /** Display name, sanitized; never used to build the R2 key. */
    filename: text("filename").notNull(),
    /** From our own table of formats, never from the client. */
    content_type: text("content_type").notNull(),
    size: integer("size").notNull(),
    /** Generated server side: `{userId}/{offerId}/{kind}/{uuid}`. */
    r2_key: text("r2_key").notNull(),
    uploaded_at: text("uploaded_at").notNull(),
  },
  (t) => [uniqueIndex("documents_offer_kind").on(t.offer_id, t.kind), index("documents_user").on(t.user_id)]
)
