// A server component that reads through the data seam, per ADR-0400 and ADR-0701.
import { formatMoney } from "@libs/money";
import { getTranslations } from "next-intl/server";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Link } from "@/i18n/navigation";
import { listProducts } from "@/lib/data/catalog";

export default async function Products({
  searchParams,
}: {
  searchParams: Promise<{ cursor?: string }>;
}) {
  const t = await getTranslations("panel.products");
  const { cursor } = await searchParams;
  const page = await listProducts(cursor);
  const products = page.items;

  return (
    <main className="mx-auto max-w-3xl p-6">
      <h1 className="text-2xl font-semibold">{t("title")}</h1>
      <Table className="mt-4">
        <TableHeader>
          <TableRow>
            <TableHead>{t("columnName")}</TableHead>
            <TableHead>{t("columnPrice")}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {products.map((product) => (
            <TableRow key={product.id}>
              <TableCell className="font-medium">{product.name}</TableCell>
              {/* formatMoney, not `/ 100` and a hardcoded `$`: the minor digits and the symbol
              belong to the currency. The amount is a decimal string, so it never passes
              through a double, per ADR-0300. */}
              <TableCell className="tabular-nums">{formatMoney(product.price)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <p className="mt-4 flex gap-4">
        {cursor ? (
          <Link href="/panel/products" className="text-primary hover:underline">
            {t("first")}
          </Link>
        ) : null}
        {page.next_cursor ? (
          <Link
            href={{ pathname: "/panel/products", query: { cursor: page.next_cursor } }}
            className="text-primary hover:underline"
          >
            {t("next")}
          </Link>
        ) : null}
      </p>
    </main>
  );
}
