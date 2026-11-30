import { defineConfig } from "drizzle-kit"

// Migrations are generated here and applied with `wrangler d1 migrations apply`.
export default defineConfig({
  dialect: "sqlite",
  schema: ["./lib/schema.ts", "./lib/auth-schema.ts", "./lib/oauth-schema.ts", "./lib/signup-codes.ts"],
  out: "./drizzle",
})
