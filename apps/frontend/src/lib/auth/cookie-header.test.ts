import { RequestCookies } from "next/dist/compiled/@edge-runtime/cookies";
import { describe, expect, it } from "vitest";
import { cookieHeader } from "./cookie-header";

const SESSION = "ory_kratos_session=MTc2NjA1OTY0MnxEWDhF==";

describe("cookieHeader", () => {
  it("keeps the browser's value after the proxy sets a cookie", () => {
    const sent = new Headers({ cookie: SESSION });
    const cookies = new RequestCookies(sent);
    // What Next does when the proxy sets `__Host-locale`: it writes every request cookie back, URL-encoded.
    cookies.set("__Host-locale", "de");
    expect(sent.get("cookie")).toContain("%3D%3D");

    const render = new RequestCookies(new Headers({ cookie: sent.get("cookie") ?? "" }));
    expect(cookieHeader(render.getAll())).toBe(`${SESSION}; __Host-locale=de`);
  });

  it("is empty for a request with no cookie", () => {
    expect(cookieHeader(new RequestCookies(new Headers()).getAll())).toBe("");
  });
});
