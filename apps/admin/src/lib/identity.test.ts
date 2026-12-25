import { describe, expect, it } from "vitest";
import { identityHeaders } from "./identity";

describe("identity headers", () => {
  it("AUZ-015 a call names the operator next to the console's subject", () => {
    expect(identityHeaders("op-1")).toEqual({
      "X-User-Id": "admin-console",
      "X-Acting-User": "op-1",
    });
  });

  it("AUZ-015 a call with no operator from the edge sends only the subject", () => {
    expect(identityHeaders(null)).toEqual({ "X-User-Id": "admin-console" });
  });
});
