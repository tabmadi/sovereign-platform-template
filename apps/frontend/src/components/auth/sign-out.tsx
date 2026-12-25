// The sign-out control of every page that needs a session, per OWASP ASVS 5.0 V7.4.4. It is a form, so it signs out with a POST.
import { getTranslations } from "next-intl/server";

export async function SignOut() {
  const t = await getTranslations("common");
  return (
    <form action="/auth/logout" method="post" className="flex justify-end p-4">
      <button type="submit" className="text-primary text-sm hover:underline">
        {t("signOut")}
      </button>
    </form>
  );
}
