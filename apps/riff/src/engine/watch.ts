/** Wraps `target` so every write anywhere inside it calls `onWrite`. */
export function watch<T extends object>(target: T, onWrite: () => void): T {
  const proxies = new WeakMap<object, object>();
  const wrap = (obj: object): object => {
    let p = proxies.get(obj);
    if (!p) {
      p = new Proxy(obj, {
        get(t, k, r) {
          const v = Reflect.get(t, k, r);
          return v && typeof v === "object" ? wrap(v) : v;
        },
        set(t, k, v, r) {
          onWrite();
          return Reflect.set(t, k, v, r);
        },
        deleteProperty(t, k) {
          onWrite();
          return Reflect.deleteProperty(t, k);
        },
      });
      proxies.set(obj, p);
    }
    return p;
  };
  return wrap(target) as T;
}

/** Proxies hand out proxies; storage and snapshots need the plain values. */
export const plain = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
