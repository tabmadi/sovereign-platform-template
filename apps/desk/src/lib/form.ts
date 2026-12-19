// Reads one field of a submitted form.

/** The text of one form field, or the fallback when the field is missing or is a file. */
export function formText(form: FormData, name: string, fallback = ""): string {
  const value = form.get(name);
  return typeof value === "string" ? value : fallback;
}
