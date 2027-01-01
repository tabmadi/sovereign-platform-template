// The cookie header that a server call forwards, per ADR-0304. Next decodes each value, and this joins them back unchanged.
// When the proxy sets a cookie, the render gets a header that Next rebuilt with every value URL-encoded. Kratos then
// reads the `=` of a session cookie as `%3D`, finds no session, and the page shows a signed-out view.

type Cookie = { name: string; value: string };

/** The `cookie` header of the given cookies, with each value as the browser sent it. */
export function cookieHeader(cookies: readonly Cookie[]): string {
  return cookies.map((c) => `${c.name}=${c.value}`).join("; ");
}
