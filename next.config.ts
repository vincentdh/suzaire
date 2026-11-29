import { initOpenNextCloudflareForDev } from "@opennextjs/cloudflare"
import type { NextConfig } from "next"

// Hosts allowed to open the dev server besides localhost (e.g. a phone on the LAN),
// comma-separated in ALLOWED_DEV_ORIGINS (see .env.example).
const allowedDevOrigins = (process.env.ALLOWED_DEV_ORIGINS ?? "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean)

const nextConfig: NextConfig = {
  allowedDevOrigins,
}

export default nextConfig

// Gives `next dev` the Worker bindings (D1) through local emulation.
void initOpenNextCloudflareForDev()
