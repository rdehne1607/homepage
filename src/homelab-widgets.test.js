import { describe, expect, it, vi } from "vitest";
import { collect, measure } from "../homelab/metrics.mjs";
import { edit, visible } from "../homelab/store.mjs";
import { populate } from "../homelab/widgets.mjs";

describe("Homelab application cards", () => {
  it("fetches only authorized IDs, omits upstream secrets and checks live revocations", async () => {
    vi.stubEnv(
      "HOMELAB_WIDGETS",
      JSON.stringify(["movies", "dns"].map((id) => ({ id, href: "https://" + id + ".example.org/", title: id }))),
    );
    vi.stubEnv("ADMIN_GROUP_ID", "a");
    const data = {
      Users: [{ id: "user", externalId: "alice", active: true }],
      Groups: [
        { id: "g", externalId: "a", members: [{ value: "user" }] },
        { id: "h", externalId: "b", members: [] },
      ],
      items: [],
      version: 0,
    };
    const body = { op: "save", groups: ["g"], title: "Movies", type: "metric", version: 0 };
    expect(() => edit(data, "alice", { ...body, value: "https://bad.example.org" })).toThrow();
    edit(data, "alice", { ...body, value: "movies" });
    edit(data, "alice", { ...body, title: "DNS", value: "dns", groups: ["h"], version: 1 });
    const get = vi.fn(async () => ({
      movies: [
        ["Films", 0],
        ["Token", "private"],
      ],
      dns: [["Queries", 51]],
    }));
    const v = await populate(visible(data, "alice"), false, get);
    expect(get).toHaveBeenCalledWith(["movies"]);
    expect(v.items[0].stats).toEqual([["Films", 0]]);
    expect(JSON.stringify(v)).not.toMatch(/private|dns/);
    data.Groups[0].members = [];
    expect((await populate(visible(data, "alice"), false, get)).items).toEqual([]);
    expect(get).toHaveBeenCalledTimes(1);
    vi.unstubAllEnvs();
  });
  it("uses scoped client credentials, resource targeting and server-only bearer headers", async () => {
    const request = vi.fn(async (url, opt) => {
      expect(opt.redirect).toBe("error");
      if (url.pathname.endsWith("/token")) {
        expect(opt.body.get("grant_type")).toBe("client_credentials");
        expect(opt.body.get("resource")).toBe("https://movies.example.org");
        expect(opt.body.get("scope")).toBe("movies.stats");
        return Response.json({ token_type: "Bearer", access_token: "fixture", expires_in: 100 });
      }
      expect(opt.headers.Authorization).toBe("Bearer fixture");
      return Response.json({ MovieCount: 3, SeriesCount: 2, EpisodeCount: 61, session: "sensitive" });
    });
    const src = {
      auth: "oauth",
      type: "jellyfin",
      resource: "https://movies.example.org",
      url: "https://movies.example.org",
      client: "metrics",
      scope: "movies.stats",
    };
    const env = { WIDGET_ISSUER: "https://issuer.example.org", WIDGET_KEY_MOVIES: "fixture" };
    expect(await collect("movies", src, env, request)).toEqual([
      ["Movies", 3],
      ["Series", 2],
      ["Episodes", 61],
    ]);
    await collect("movies", src, env, request);
    expect(request).toHaveBeenCalledTimes(3);
    await expect(collect("movies", { ...src, url: "http://movies.example.org" }, env, request)).rejects.toThrow();
  });
  it("does not turn unavailable data into zero counts", async () => {
    await expect(measure("jellyfin", async () => ({}))).rejects.toThrow();
    expect(
      await measure("netbird", async () => "signal_active_peers 2\nrelay_peers 1\nrelay_peers_active 0\n"),
    ).toEqual([
      ["Signal peers", 2],
      ["Relay peers", 1],
      ["Relay active", 0],
    ]);
    expect(
      (
        await measure("technitium", async () => ({
          response: { stats: { totalQueries: 50, totalCached: 44, totalServerFailure: 0 }, topDomains: ["private"] },
        }))
      )[0][1],
    ).toBe(50);
  });
});
it("uses qBittorrent's port-specific cookie only for the fixed status endpoint", async () => {
  const result = await collect(
    "qb",
    { url: "http://test.invalid:8080", auth: "qb", type: "qbittorrent" },
    { WIDGET_KEY_QB: "fixture" },
    async (u, opts) => {
      if (opts.method === "POST")
        return new Response("Ok.", { headers: { "Set-Cookie": "QBT_SID_8080=fixture; HttpOnly" } });
      expect(u.pathname).toBe("/api/v2/transfer/info");
      expect(opts.headers.Cookie).toBe("QBT_SID_8080=fixture");
      return Response.json({ dl_info_speed: 0, up_info_speed: 1048576, up_info_data: 0 });
    },
  );
  expect(result[1][1]).toBe(1);
});
