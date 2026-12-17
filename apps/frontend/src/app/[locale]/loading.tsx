// Root loading boundary, per ADR-0400. A route group can override it with its own version.
import { useTranslations } from "next-intl";
import { LoadingBar } from "@/components/loading-bar";

export default function Loading() {
  const t = useTranslations("errors");
  return <LoadingBar label={t("loading")} />;
}
