export class ApiError extends Error {
  readonly status: number
  readonly code: string
  // A sentence a person can act on, sent with the code.
  readonly detail?: string

  constructor(status: number, code: string, detail?: string) {
    super(detail ? `${code}: ${detail}` : code)
    this.status = status
    this.code = code
    if (detail !== undefined) this.detail = detail
  }
}
