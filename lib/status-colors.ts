// Status colors: card borders and filter chips. Client-safe (no server imports).
// Tailwind only sees full class names written in source: never build them from parts.

import type { StatusCode } from "./constants.ts"

type Color = "blue" | "green" | "pink" | "red" | "lime"

export const STATUS_COLOR: Record<StatusCode, Color> = {
  // Job offers
  new: "green",
  to_review: "blue",
  rejected_ai: "red",
  rejected_human: "red",
  // Applications
  to_apply: "blue",
  ready: "green",
  sent: "pink",
  no_response: "red",
  declined: "red",
  interview: "lime",
  offer: "lime",
}

// Border, plus a discreet glow of the same color while the card is hovered.
const CARD: Record<Color, string> = {
  blue: "ring-blue-500/70 hover:shadow-[0_0_14px_-4px_var(--color-blue-500)]",
  green: "ring-green-500/70 hover:shadow-[0_0_14px_-4px_var(--color-green-500)]",
  pink: "ring-pink-500/70 hover:shadow-[0_0_14px_-4px_var(--color-pink-500)]",
  red: "ring-red-500/70 hover:shadow-[0_0_14px_-4px_var(--color-red-500)]",
  lime: "ring-2 ring-lime-500 bg-lime-500/10 hover:shadow-[0_0_14px_-4px_var(--color-lime-500)]",
}

const CHIP: Record<Color, { idle: string; active: string }> = {
  blue: { idle: "border-blue-500/60", active: "border-blue-500 bg-blue-500/25" },
  green: { idle: "border-green-500/60", active: "border-green-500 bg-green-500/25" },
  pink: { idle: "border-pink-500/60", active: "border-pink-500 bg-pink-500/25" },
  red: { idle: "border-red-500/60", active: "border-red-500 bg-red-500/25" },
  lime: { idle: "border-lime-500/60", active: "border-lime-500 bg-lime-500/25" },
}

export const cardColor = (status: StatusCode) => CARD[STATUS_COLOR[status]]
export const chipColor = (status: StatusCode, active: boolean) =>
  CHIP[STATUS_COLOR[status]][active ? "active" : "idle"]
