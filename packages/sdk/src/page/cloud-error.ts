export class CloudError extends Error {
  readonly code: string;
  readonly status: number;
  readonly details: Record<string, unknown>;
  constructor(code: string, message: string, status = 0, details: Record<string, unknown> = {}) {
    super(message);
    this.name = "CloudError";
    this.code = code;
    this.status = status;
    this.details = details;
  }
}
