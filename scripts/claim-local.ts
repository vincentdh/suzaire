// Gives the data of the former single local user to a real account.
//
//   node scripts/claim-local.ts you@example.com
//
// Sets offers.user_id = 'local' to the id of the account with that email.
// Run by the owner of the machine (it opens the local D1 file directly); there
// is no web or MCP entry point, so a second sign-up cannot trigger it.
// Refuses an unknown email, and does nothing if no 'local' offer is left.
import { DatabaseSync } from "node:sqlite"

import { dbPath } from "../lib/node-db.ts"
import { DEFAULT_USER_ID } from "../lib/context.ts"

const email = process.argv[2]?.trim().toLowerCase()
if (!email) {
  console.error("Usage: node scripts/claim-local.ts <email of the account>")
  process.exit(1)
}

const db = new DatabaseSync(dbPath())
const user = db.prepare("SELECT id FROM user WHERE lower(email) = ?").get(email) as
  | { id: string }
  | undefined
if (!user) {
  console.error(`No account with the email ${email}. Sign up first.`)
  process.exit(1)
}
const result = db
  .prepare("UPDATE offers SET user_id = ? WHERE user_id = ?")
  .run(user.id, DEFAULT_USER_ID)
console.log(`${result.changes} offer(s) now belong to ${email}.`)
db.close()
