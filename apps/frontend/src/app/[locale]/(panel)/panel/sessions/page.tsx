// The other sessions of the signed-in person, per SES-003.
import { getTranslations } from "next-intl/server";
import { requestCookie } from "@/lib/auth/request-cookie";
import { otherSessions } from "@/lib/auth/sessions";
import { endAction, endOthersAction } from "./actions";

export default async function Sessions() {
  const t = await getTranslations("panel.sessions");
  const sessions = await otherSessions(await requestCookie());
  return (
    <main className="mx-auto max-w-3xl p-6">
      <h1 className="text-2xl font-semibold">{t("title")}</h1>
      <p className="mt-2 text-sm">{t("intro")}</p>
      {sessions.length === 0 ? <p className="mt-4 text-sm">{t("none")}</p> : null}
      <ul className="mt-4 space-y-3">
        {sessions.map((s) => (
          <li
            key={s.id}
            className="flex items-center justify-between gap-4 rounded-md border p-3 text-sm"
          >
            <span>
              <span className="block">{s.device || t("unknownDevice")}</span>
              <span className="block text-muted-foreground">
                {t("signedIn", { at: s.authenticatedAt })}
              </span>
            </span>
            <form action={endAction}>
              <input type="hidden" name="id" value={s.id} />
              <button type="submit" className="text-primary hover:underline">
                {t("end")}
              </button>
            </form>
          </li>
        ))}
      </ul>
      {sessions.length > 0 ? (
        <form action={endOthersAction} className="mt-4">
          <button type="submit" className="text-primary text-sm hover:underline">
            {t("endAll")}
          </button>
        </form>
      ) : null}
    </main>
  );
}
