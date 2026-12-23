import { describe, expect, it } from "vitest";
import { securityTxt } from "./security-txt";

describe("securityTxt", () => {
  const now = new Date("2026-01-01T00:00:00Z");

  it("states the contact and an expiry a week ahead", () => {
    expect(securityTxt("mailto:security@example.com", now)).toBe(
      "Contact: mailto:security@example.com\nExpires: 2026-01-08T00:00:00.000Z\nPreferred-Languages: en\n",
    );
  });

  it("refuses a contact that is not a mailto: or https: URI", () => {
    for (const contact of ["", "security@example.com", "http://example.com"]) {
      expect(() => securityTxt(contact, now)).toThrow("SECURITY_CONTACT");
    }
  });
});
