// Test helpers: tiny valid files in the three accepted formats, and a fake R2 bucket.

import type { DocsBucket } from "../lib/context.ts"

const enc = new TextEncoder()

function u16(n: number) {
  return [n & 0xff, (n >> 8) & 0xff]
}
function u32(n: number) {
  return [n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, (n >> 24) & 0xff]
}

/** A ZIP with stored (uncompressed) entries, in order. CRC is left at 0: our checks never read it. */
export function zip(entries: [string, string][]): Uint8Array {
  const out: number[] = []
  const central: number[] = []
  for (const [name, content] of entries) {
    const n = [...enc.encode(name)]
    const data = [...enc.encode(content)]
    const offset = out.length
    out.push(...u32(0x04034b50), ...u16(20), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(data.length), ...u32(data.length), ...u16(n.length), ...u16(0), ...n, ...data)
    central.push(...u32(0x02014b50), ...u16(20), ...u16(20), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(data.length), ...u32(data.length), ...u16(n.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(offset), ...n)
  }
  const cdOffset = out.length
  out.push(...central)
  out.push(...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(entries.length), ...u16(entries.length), ...u32(central.length), ...u32(cdOffset), ...u16(0))
  return Uint8Array.from(out)
}

export const pdf = (extra = "") => enc.encode(`%PDF-1.7\n${extra}\n%%EOF`)
export const odt = () =>
  zip([
    ["mimetype", "application/vnd.oasis.opendocument.text"],
    ["content.xml", "<office:document-content/>"],
  ])
export const docx = () =>
  zip([
    ["[Content_Types].xml", "<Types/>"],
    ["word/document.xml", "<w:document/>"],
  ])

/** In-memory R2 subset: put, get, delete (plus helpers for assertions). */
export class FakeBucket implements DocsBucket {
  objects = new Map<string, { bytes: Uint8Array; contentType?: string }>()
  failPut = false
  async put(key: string, value: Uint8Array | ArrayBuffer, options?: { httpMetadata?: { contentType?: string } }) {
    if (this.failPut) throw new Error("R2 put failed")
    this.objects.set(key, { bytes: new Uint8Array(value as ArrayBuffer).slice(), contentType: options?.httpMetadata?.contentType })
  }
  async get(key: string) {
    const o = this.objects.get(key)
    return o ? { arrayBuffer: async () => o.bytes.slice().buffer as ArrayBuffer } : null
  }
  async delete(key: string) {
    this.objects.delete(key)
  }
}
