// The catalogue namespaces that each route group sends to the browser, per ADR-0400. The whole catalogue grows with every page.
// A server component translates on the server, so a page carries only what its client components read.
// client-namespaces.test.ts walks the client code of each group and fails on a namespace that a list misses.
export const CLIENT_NAMESPACES = {
  // The error boundaries of the root layout. A group with no own list gets this one.
  root: ["errors"],
  landing: ["errors", "auth", "common"],
  panel: ["errors", "panel"],
  devportal: ["errors", "common"],
} as const;
