// An error that a handler cannot show goes to the window's error handlers, which Faro reports, per ADR-0500.
// A timer rethrows it, so it reaches them as an uncaught error and not as a silent rejection.
export function reportUnhandled(error: unknown): void {
  setTimeout(() => {
    throw error;
  });
}
