import { afterEach, expect, it, vi } from "vitest";
import { collect } from "../homelab/metrics.mjs";
import { netbirdGauges } from "../homelab/netbird.mjs";
import { populate, readMetrics } from "../homelab/widgets.mjs";

afterEach(() => vi.unstubAllEnvs());

it("keeps signal and relay counts distinct and suppresses all labels and timestamps", () => {
  expect(
    netbirdGauges(
      '# HELP signal_active_peers peers\nsignal_active_peers{hidden="private peer"} 2 123456789\r\nrelay_peers_active 0\nrelay_peers_idle 1\nrelay_peers 1\nother 87',
    ),
  ).toEqual([
    ["Signal peers", 2],
    ["Relay peers", 1],
    ["Relay active", 0],
    ["Relay idle", 1],
  ]);
  expect(netbirdGauges("relay_peers 0")).toEqual([["Relay peers", 0]]);
  for (const bad of ["# empty", "relay_peers NaN", "signal_active_peers -1", "relay_peers 2\nrelay_peers 3"])
    expect(() => netbirdGauges(bad)).toThrow();
});

it("only fetches the fixed source for an authorized dashboard card, with no backend credentials", async () => {
  vi.stubEnv("HOMEPAGE_NETBIRD_METRICS", "lab-homepage-netbird");
  vi.stubEnv(
    "HOMELAB_WIDGETS",
    JSON.stringify([{ id: "netbird", title: "NetBird", href: "https://vpn.example.org/" }]),
  );
  const request = vi.fn(async (url, opts) => {
    expect(url).toBe("http://lab-homepage-netbird:9090/metrics");
    expect(opts.redirect).toBe("error");
    expect(opts.headers.Authorization).toBeUndefined();
    return new Response("signal_active_peers 2\n");
  });
  const get = (ids) => readMetrics(ids, request);
  await populate({ items: [] }, false, get);
  await expect(get(["anything"])).rejects.toThrow();
  expect(request).not.toHaveBeenCalled();
  const result = await populate({ items: [{ type: "metric", value: "netbird" }] }, false, get);
  expect(result.items[0].stats).toEqual([["Signal peers", 2]]);
  await get(["netbird"]);
  expect(request).toHaveBeenCalledTimes(1);
});

it("uses OAuth on management endpoints and discards peer identities and service users", async () => {
  const src = {
    type: "netbird",
    auth: "oauth",
    url: "https://vpn.example.org",
    resource: "https://vpn.example.org",
    client: "metrics",
    scope: "peers.read users.read",
  };
  const env = { WIDGET_ISSUER: "https://id.example.org", WIDGET_KEY_NETBIRD: "fixture" };
  const fetcher = vi.fn(async (url, opt) => {
    if (url.pathname.endsWith("/token"))
      return Response.json({ access_token: "fixture", token_type: "Bearer", expires_in: 120 });
    expect(opt.headers.Authorization).toBe("Bearer fixture");
    expect(opt.redirect).toBe("error");
    if (url.pathname === "/api/peers")
      return Response.json([
        { name: "private", connected: true },
        { connected: false, login_expired: true },
      ]);
    expect(url.pathname + url.search).toBe("/api/users?service_user=false");
    return Response.json([{ is_service_user: false, email: "private" }, { is_service_user: true }]);
  });
  expect(await collect("netbird", src, env, fetcher)).toEqual([
    ["Online", 1],
    ["Total peers", 2],
    ["Login expired", 1],
    ["Users", 1],
  ]);
  expect(fetcher).toHaveBeenCalledTimes(3);
  await expect(collect("netbird", src, env, async () => new Response(null, { status: 403 }))).rejects.toThrow();
});
