export class ApiError extends Error {
  readonly status: number
  readonly code: string
  // A sentence a person can act on.
  readonly detail?: string
  // Sent along with the code.
  readonly extra?: Record<string, unknown>

  constructor(status: number, code: string, detail?: string, extra?: Record<string, unknown>) {
    super(detail ? `${code}: ${detail}` : code)
    this.status = status
    this.code = code
    if (detail !== undefined) this.detail = detail
    if (extra !== undefined) this.extra = extra
  }
}
