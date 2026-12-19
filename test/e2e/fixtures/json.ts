// The one place that types a JSON response body. The caller names the type that the service or tool answers with.
// A JSON body has no type at run time, so a cast here names it, and no spec needs one.

// oxlint-disable-next-line typescript/no-unnecessary-type-parameters
export async function readJson<T>(res: { json(): Promise<unknown> }): Promise<T> {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return (await res.json()) as T;
}
