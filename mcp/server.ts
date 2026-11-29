import path from "node:path"

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js"

// The DB path is resolved from the project root, whatever the caller's cwd.
process.env.SUZAIRE_ROOT ??= path.resolve(import.meta.dirname, "..")

const { registerTools } = await import("./tools.ts")
const { nodeCtx } = await import("../lib/node-db.ts")

// Everything this server writes to the history is flagged as done by an AI agent.
const server = new McpServer({ name: "suzaire", version: "0.1.0" })
registerTools(server, nodeCtx("ai"))

await server.connect(new StdioServerTransport())
