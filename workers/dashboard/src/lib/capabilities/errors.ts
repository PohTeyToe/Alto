/** An error an app sees from a shell capability; `code` is stable. */
export class CapabilityError extends Error {
  constructor(
    readonly code: "not-configured" | "denied" | "unavailable" | "bad-request" | "too-large" | "over-limit" | "rate-limited" | "provider" | "not-declared",
    message: string,
  ) {
    super(message);
    this.name = "CapabilityError";
  }
}

/** The person's AI gateway app has no key for the provider the app asked for, and they haven't let another answer it: the shell asks (ai-instead.ts). */
export class OtherProviderError extends CapabilityError {
  constructor(message: string) {
    super("not-configured", message);
  }
}
