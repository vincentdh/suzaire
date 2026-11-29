// Library errors are codes; the UI translates them. No imports: client-safe.

export const ERROR_MESSAGES = {
  offer_not_found: "Offer not found: {id}",
  employer_required: "The employer is required.",
  unknown_status: "Unknown status: {status}",
  note_empty: "The note is empty.",
  salary_invalid: "The salary must be a number.",
  invalid_field: "Invalid value for {field}.",
  document_not_found: "No cover letter for offer {id}.",
  document_empty: "The file is empty.",
  document_too_large: "The file is too large (maximum {max} MB).",
  document_type_unsupported: "Unsupported file type. Accepted formats: PDF, ODT, DOCX.",
  document_invalid: "The content of the file does not match its extension ({format}).",
  storage_unavailable: "Document storage is not available.",
  signed_url_invalid: "This link is not valid.",
  signed_url_expired: "This link has expired.",
} as const

export type ErrorCode = keyof typeof ERROR_MESSAGES
export type ErrorParams = Record<string, string | number>

/** Default (English) rendering of an error code. The i18n track replaces it with translations. */
export function errorMessage(code: ErrorCode, params: ErrorParams = {}): string {
  return ERROR_MESSAGES[code].replace(/\{(\w+)\}/g, (_, key: string) => String(params[key] ?? ""))
}

export class OfferError extends Error {
  code: ErrorCode
  params: ErrorParams

  constructor(code: ErrorCode, params: ErrorParams = {}) {
    super(errorMessage(code, params))
    this.name = "OfferError"
    this.code = code
    this.params = params
  }
}
