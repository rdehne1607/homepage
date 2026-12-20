import { afterEach, expect, it, vi } from "vitest";
import { active, end } from "../homelab/session.mjs";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
it("requires a current grant for this client and user and logs out server-side", async () => {
  vi.stubEnv("HOMEPAGE_OIDC_ISSUER", "https://identity.example.org/realms/test");
  vi.stubEnv("HOMEPAGE_OIDC_CLIENT_ID", "homepage");
  vi.stubEnv("HOMEPAGE_OIDC_CLIENT_SECRET", "test");
  const token = { grant: "example", sub: "one", client: "homepage" };
  const result = { active: true, sub: "one", client_id: "homepage" };
  const send = vi.fn(async () => ({ ok: true, json: async () => result }));
  vi.stubGlobal("fetch", send);
  expect(await active({})).toBe(false);
  expect(await active({ ...token, client: "other" })).toBe(false);
  expect(send).not.toHaveBeenCalled();
  expect(await active(token)).toBe(true);
  expect(await active({ ...token, sub: "two" })).toBe(false);
  result.active = false;
  expect(await active(token)).toBe(false);
  await end(token);
  const [url, opts] = send.mock.calls.at(-1);
  expect(url).toMatch(/openid-connect\/logout$/);
  expect(opts.redirect).toBe("error");
  expect(opts.body.get("refresh_token")).toBe(token.grant);
  send.mockResolvedValue({ ok: false });
  await expect(active(token)).rejects.toThrow("unavailable");
});
