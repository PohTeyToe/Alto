// alto.town and www.alto.town lead to the same path on alto-os.com, for now. A 302, so no browser remembers it once
// alto.town has pages of its own.
export default {
  fetch(request: Request): Response {
    const { pathname, search } = new URL(request.url);
    return new Response(null, { status: 302, headers: { Location: `https://alto-os.com${pathname}${search}`, "Cache-Control": "no-store" } });
  },
};
