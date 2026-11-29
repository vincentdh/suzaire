import { readFileSync } from "node:fs"
import path from "node:path"

import { nodeCtx, projectRoot } from "../lib/node-db.ts"
import { countOffers, createOffer, type OfferInput } from "../lib/offers.ts"

// Usage: node scripts/seed.ts [--force]
// Imports data/seed.json into an empty database.

const ctx = nodeCtx("human")
const force = process.argv.includes("--force")
const existing = await countOffers(ctx)
if (existing > 0 && !force) {
  console.error(`The database already holds ${existing} offers. Nothing was imported (use --force).`)
  process.exit(1)
}

const file = path.join(projectRoot(), "data", "seed.json")
const rows = JSON.parse(readFileSync(file, "utf8")) as OfferInput[]
for (const row of rows) await createOffer(ctx, row)
console.log(`${rows.length} offers imported from ${file}.`)
