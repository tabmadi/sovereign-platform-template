// The outcome of a read or a write against the forge, per DSK-014 and DSK-064.

import { DisallowedCallError } from "./allowlist";
import { ForgeError, ForgeUnavailableError } from "./forge";

export type Loaded<T> = { ok: true; data: T } | { ok: false; reason: string };

export function reasonOf(error: unknown): string {
  if (error instanceof ForgeUnavailableError) {
    return "The forge is unavailable. Try again in a moment.";
  }
  if (error instanceof ForgeError) {
    if (error.status === 403) {
      return "The forge refused this. You may not have the rights for it.";
    }
    if (error.status === 404) {
      return "The forge has no such item, or you cannot see it.";
    }
    return `The forge refused this: ${error.message}`;
  }
  if (error instanceof DisallowedCallError) {
    return "Desk does not make this call.";
  }
  throw error;
}

/** A read that returns no data when it fails, so a page never shows older data as current, per DSK-014. */
export async function load<T>(read: () => Promise<T>): Promise<Loaded<T>> {
  try {
    return { ok: true, data: await read() };
  } catch (error) {
    return { ok: false, reason: reasonOf(error) };
  }
}

/** The state of a form after a write. A failed write keeps the input, per DSK-064. */
export type FormState = { ok?: boolean; error?: string; values?: Record<string, string> };

export function valuesOf(form: FormData): Record<string, string> {
  const values: Record<string, string> = {};
  for (const [key, value] of form.entries()) {
    if (typeof value === "string" && !key.startsWith("$")) {
      values[key] = value;
    }
  }
  return values;
}

export async function attempt(form: FormData, write: () => Promise<void>): Promise<FormState> {
  try {
    await write();
    return { ok: true };
  } catch (error) {
    return { ok: false, error: reasonOf(error), values: valuesOf(form) };
  }
}
