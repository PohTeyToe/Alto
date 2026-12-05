// pr-summary's web/src/lib/utils.ts re-exports the `cn` package; the vendored components only pass strings.
export const cn = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(" ");
