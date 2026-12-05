// vendor/src/github.ts's Worker-only prViewCached names Cloudflare's KVNamespace; the app never calls it.
interface KVNamespace {
  get<T>(key: string, type: "json"): Promise<T | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
}
