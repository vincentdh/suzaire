import path from "node:path"

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js"
import { z } from "zod"

// The DB path is resolved from the project root, whatever the caller's cwd.
process.env.SUZAIRE_ROOT ??= path.resolve(import.meta.dirname, "..")

const offers = await import("../lib/offers.ts")
const { nodeCtx } = await import("../lib/node-db.ts")
const { STATUS_CODES, STATUSES } = offers
// Everything this server writes to the history is flagged as done by an AI agent.
// Transitional: opens the local D1 file until the HTTP route replaces this server (step 4).
const ctx = nodeCtx("ai")

const statusEnum = z.enum(STATUS_CODES)
const statusHelp = STATUSES.map((s) => `${s.code} = ${s.label} (${s.hint})`).join("; ")

const offerFields = {
  employer: z.string().describe("Employer name"),
  title: z.string().optional().describe("Job title"),
  url: z.string().optional().describe("Link to the job posting"),
  source: z.string().optional().describe("Site where the offer was seen (Indeed, ZipRecruiter, etc.)"),
  language: z.enum(["fr", "en"]).optional().describe("Language of the posting"),
  location: z.string().optional().describe("City or region"),
  work_mode: z.enum(["remote", "hybrid", "onsite"]).optional(),
  job_type: z.string().optional().describe("Full time, permanent, contract, etc."),
  salary_min: z.number().int().optional().describe("Minimum yearly salary, in dollars"),
  salary_max: z.number().int().optional().describe("Maximum yearly salary, in dollars"),
  status: statusEnum.optional().describe(`Status. ${statusHelp}`),
  seen_at: z.string().optional().describe("Date the offer was seen, YYYY-MM-DD (default: today)"),
  folder: z.string().optional().describe("Folder of the job-search workspace that holds this application's files"),
  notes: z.string().optional().describe("Summary and reason for the decision (e.g. why it was rejected)"),
  sent_at: z
    .string()
    .optional()
    .describe("Date the application was sent, YYYY-MM-DD (set to today automatically when moving to sent without one)"),
  blocker: z
    .string()
    .optional()
    .describe(
      "Task that keeps the offer from moving forward (e.g. \"Video application to record\"). Empty string to lift the blocker."
    ),
}

function json(data: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }] }
}

function fail(error: unknown) {
  const message = error instanceof Error ? error.message : String(error)
  return { content: [{ type: "text" as const, text: message }], isError: true }
}

const server = new McpServer({ name: "suzaire", version: "0.1.0" })

server.registerTool(
  "list_offers",
  {
    title: "List offers",
    description:
      "Lists tracked job offers, with optional filters by status, text (employer, title, notes, location, blocker) and blocker.",
    inputSchema: {
      status: z.array(statusEnum).optional().describe(`Statuses to include. ${statusHelp}`),
      q: z.string().optional().describe("Text to search for; \"#12\" finds offer 12 only"),
      sort: z.enum(["updated", "seen", "salary", "employer"]).optional(),
      limit: z.number().int().positive().optional(),
      blocked: z
        .boolean()
        .optional()
        .describe("true: only blocked offers; false: only offers that are not blocked"),
    },
  },
  async (args) => {
    try {
      const rows = await offers.listOffers(ctx, args)
      return json({ count: rows.length, counts_by_status: await offers.statusCounts(ctx), offers: rows })
    } catch (e) {
      return fail(e)
    }
  }
)

server.registerTool(
  "get_offer",
  {
    title: "Offer details",
    description: "Returns one offer and its history (creation, status changes, notes, edits).",
    inputSchema: { id: z.number().int() },
  },
  async ({ id }) => {
    const offer = await offers.getOffer(ctx, id)
    if (!offer) return fail(`Offer not found: ${id}`)
    return json({ ...offer, events: await offers.listEvents(ctx, id) })
  }
)

server.registerTool(
  "add_offer",
  {
    title: "Add an offer",
    description:
      "Adds an offer to the tracker. Check first with list_offers (q = employer) that it does not exist yet.",
    inputSchema: offerFields,
  },
  async (args) => {
    try {
      return json(await offers.createOffer(ctx, args))
    } catch (e) {
      return fail(e)
    }
  }
)

server.registerTool(
  "update_offer",
  {
    title: "Update an offer",
    description:
      "Changes the given fields of an offer, including its status. Missing fields stay unchanged. A status change is logged in the history; `note` adds a note at the same time.",
    inputSchema: {
      id: z.number().int(),
      ...Object.fromEntries(
        Object.entries(offerFields).map(([k, v]) => [k, k === "employer" ? v.optional() : v])
      ),
      note: z.string().optional().describe("Note to add to the history"),
    } as typeof offerFields & { id: z.ZodNumber; note: z.ZodOptional<z.ZodString> },
  },
  async ({ id, note, ...patch }) => {
    try {
      const offer = await offers.updateOffer(ctx, id, patch)
      if (note?.trim()) await offers.addNote(ctx, id, note)
      return json({ ...offer, events: await offers.listEvents(ctx, id) })
    } catch (e) {
      return fail(e)
    }
  }
)

server.registerTool(
  "add_note",
  {
    title: "Add a note",
    description: "Adds a dated note to an offer's history.",
    inputSchema: { id: z.number().int(), body: z.string() },
  },
  async ({ id, body }) => {
    try {
      return json(await offers.addNote(ctx, id, body))
    } catch (e) {
      return fail(e)
    }
  }
)

await server.connect(new StdioServerTransport())
