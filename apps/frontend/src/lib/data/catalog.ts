// The catalog seam, per ADR-0400 and ADR-0701. It decides where a screen gets its data, and it is the only thing that fixtures change.
import { API_VERSION } from "@libs/api-version";
import type { components, paths } from "@sdks/catalog";
import { products as fixtureProducts } from "@/fixtures/catalog";
import { createServerClient } from "@/lib/server-fetch/server";
import { fixturesEnabled } from "./mode";

export type Product = components["schemas"]["Product"];
export type ProductPage = components["schemas"]["ProductPage"];

// One page of products, newest first, per ADR-0303. The cursor is the `next_cursor` of the page before.
export async function listProducts(cursor?: string): Promise<ProductPage> {
  if (fixturesEnabled) {
    return { items: fixtureProducts };
  }
  const catalog = await createServerClient<paths>();
  const { data } = await catalog.GET("/products", {
    params: { header: { "Api-Version": API_VERSION }, query: cursor ? { cursor } : {} },
  });
  return data ?? { items: [] };
}
