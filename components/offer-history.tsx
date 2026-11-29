import { BotIcon } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import type { OfferEvent } from "@/lib/constants.ts"
import { describeEvent } from "@/lib/format.ts"

/** An offer's history, oldest first; events done through the MCP get an "AI" badge. */
export function OfferHistory({ events }: { events: OfferEvent[] }) {
  if (events.length === 0) return null
  return (
    <div className="grid gap-1.5">
      <h3 className="font-medium">History</h3>
      <ol className="grid gap-1 text-muted-foreground">
        {events.map((e) => (
          <li key={e.id} className="flex items-baseline gap-1.5">
            <span className="shrink-0 font-mono">{e.at.slice(0, 16)}</span>
            {e.actor === "ai" && (
              <Badge variant="outline" className="shrink-0" title="Done by an AI agent (MCP)">
                <BotIcon />
                AI
              </Badge>
            )}
            <span>— {describeEvent(e)}</span>
          </li>
        ))}
      </ol>
    </div>
  )
}
