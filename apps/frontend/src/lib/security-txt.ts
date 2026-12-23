// The body of `/.well-known/security.txt`, per RFC 9116 and ADR-0306.
// `Expires` is computed on each request, so the file never goes stale. A week outlives the day that a cache keeps it.
const VALID_MS = 7 * 24 * 60 * 60 * 1000;

const CONTACT = /^(?:mailto:|https:\/\/)\S+$/u;

export function securityTxt(contact: string, now: Date): string {
  if (!CONTACT.test(contact)) {
    throw new Error("SECURITY_CONTACT must be a mailto: or https: URI");
  }
  const expires = new Date(now.getTime() + VALID_MS).toISOString();
  return `Contact: ${contact}\nExpires: ${expires}\nPreferred-Languages: en\n`;
}
