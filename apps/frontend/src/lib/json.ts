// The one place that types a JSON response body. The caller names the type that the contract of the endpoint gives, per ADR-0303.
// A JSON body has no type at run time, so a cast here names it, and no call site needs one.

// oxlint-disable-next-line typescript/no-unnecessary-type-parameters
export async function readJson<T>(res: Response): Promise<T> {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return (await res.json()) as T;
}
