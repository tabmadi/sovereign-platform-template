// The search params of a page, as Next.js passes them, in the form that `parseView` reads.

export type RawParams = Record<string, string | string[] | undefined>;

export function toSearchParams(raw: RawParams): URLSearchParams {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(raw)) {
    for (const item of Array.isArray(value) ? value : value === undefined ? [] : [value]) {
      params.append(key, item);
    }
  }
  return params;
}

export function first(raw: RawParams, key: string): string | null {
  const value = raw[key];
  return (Array.isArray(value) ? value[0] : value) ?? null;
}
