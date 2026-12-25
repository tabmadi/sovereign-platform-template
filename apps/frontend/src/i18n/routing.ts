// The locale set and the URL shape, per ADR-0400.
import { defineRouting } from "next-intl/routing";

/**
 * The cookie that stores the chosen locale. It is a plain constant because the proxy reads and writes it.
 * `routing.localeCookie` has the type of the library's cookie configuration, not of a name.
 */
// `__Host-` binds the cookie to this host with `Secure` and no domain, per OWASP ASVS 5.0 V3.3.3.
export const LOCALE_COOKIE = "__Host-locale";

export const routing = defineRouting({
  locales: ["en", "de", "fa"],
  defaultLocale: "en",
  localePrefix: "as-needed",
  localeCookie: { name: LOCALE_COOKIE },
});

export type Locale = (typeof routing.locales)[number];

/** Writing direction per locale, set on <html dir>. */
export const localeDirection: Record<Locale, "ltr" | "rtl"> = {
  en: "ltr",
  de: "ltr",
  fa: "rtl",
};

/** Each locale's name IN that locale, which is how a language picker names it. */
export const localeLabel: Record<Locale, string> = {
  en: "English",
  de: "Deutsch",
  fa: "فارسی",
};

export function isLocale(value: string): value is Locale {
  return (routing.locales as readonly string[]).includes(value);
}
