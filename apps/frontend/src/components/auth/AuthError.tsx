// Renderer for the Kratos self-service error flow, per ADR-0304 and ADR-0400.
"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { Link } from "@/i18n/navigation";
import { readJson } from "@/lib/json";
import { reportUnhandled } from "@/lib/observability/unhandled";

type KratosError = {
  id?: string;
  code?: number;
  status?: string;
  reason?: string;
  message?: string;
};

export function AuthError() {
  const t = useTranslations("auth.errorFlow");
  const [detail, setDetail] = useState<KratosError | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("id");
    if (!id) {
      setLoading(false);
      return;
    }
    const load = async (): Promise<void> => {
      try {
        const res = await fetch(`/auth/self-service/errors?id=${encodeURIComponent(id)}`, {
          headers: { accept: "application/json" },
          credentials: "include",
        });
        setDetail(res.ok ? ((await readJson<{ error?: KratosError }>(res)).error ?? null) : null);
      } catch {
        setDetail(null);
      } finally {
        setLoading(false);
      }
    };
    load().catch(reportUnhandled);
  }, []);

  return (
    <main className="mx-auto max-w-md p-6">
      <h1 className="text-2xl font-semibold">{t("title")}</h1>
      {loading ? (
        <p className="mt-2 text-muted-foreground">{t("loading")}</p>
      ) : (
        <p className="mt-2 text-destructive">{detail?.reason ?? detail?.message ?? t("generic")}</p>
      )}
      <Link href="/auth/login" className="mt-4 block text-sm text-primary hover:underline">
        {t("toLogin")}
      </Link>
    </main>
  );
}
