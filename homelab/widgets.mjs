import { readNetbird } from "./netbird.mjs";

// Only the operator-supplied catalog selects a source. Entries never supply a request URL.
export function catalog() {
  const list = JSON.parse(process.env.HOMELAB_WIDGETS || "[]");
  if (
    !Array.isArray(list) ||
    list.some(
      (x) =>
        !/^[a-z][a-z0-9-]{0,55}$/.test(x.id) ||
        !x.title ||
        !URL.canParse(x.href) ||
        new URL(x.href).protocol !== "https:" ||
        new URL(x.href).username ||
        new URL(x.href).password,
    )
  )
    throw Error("Invalid widget catalog");
  return list.map(({ id, title, href }) => ({ id, title, href }));
}
const tokens = new Map();
export async function bearer({ issuer, client, secret, scope, resource }, request = fetch) {
  const endpoint = new URL(issuer + "/protocol/openid-connect/token");
  if (endpoint.protocol !== "https:" || !client || !secret || !scope) throw Error("Missing OAuth configuration");
  const key = JSON.stringify([issuer, client, scope, resource]);
  if (tokens.get(key)?.until > Date.now()) return tokens.get(key).value;
  const value = (async () => {
    const form = new URLSearchParams({ grant_type: "client_credentials", scope });
    if (resource) form.set("resource", resource);
    const basic = Buffer.from([client, secret].map(encodeURIComponent).join(":")).toString("base64");
    const response = await request(endpoint, {
      method: "POST",
      headers: { Authorization: "Basic " + basic },
      body: form,
      redirect: "error",
      signal: AbortSignal.timeout(4500),
    });
    if (!response.ok) throw Error("Token exchange failed");
    const data = await response.json();
    if (!data.access_token || data.token_type?.toLowerCase() !== "bearer" || !(data.expires_in > 0))
      throw Error("Invalid token response");
    tokens.set(key, {
      value: data.access_token,
      until: Date.now() + Math.max(0, Math.min(270, data.expires_in - 30)) * 1000,
    });
    return data.access_token;
  })();
  tokens.set(key, { value, until: Date.now() + 5000 });
  try {
    return await value;
  } catch (e) {
    tokens.delete(key);
    throw e;
  }
}
export async function readMetrics(ids, request = fetch) {
  if (process.env.HOMEPAGE_NETBIRD_METRICS) {
    if (ids.length !== 1 || ids[0] !== "netbird") throw Error("Unknown metrics source");
    return readNetbird(request);
  }
  const token = await bearer(
    {
      issuer: process.env.HOMEPAGE_OIDC_ISSUER,
      client: process.env.WIDGET_CLIENT_ID,
      secret: process.env.WIDGET_CLIENT_SECRET,
      scope: "homepage.metrics",
    },
    request,
  );
  const target = new URL("/v1/metrics", process.env.WIDGET_COLLECTOR);
  target.searchParams.set("ids", ids.join(","));
  const res = await request(target, {
    headers: { Authorization: "Bearer " + token },
    redirect: "error",
    signal: AbortSignal.timeout(5500),
  });
  if (!res.ok) throw Error("Metrics unavailable");
  return res.json();
}
export async function populate(view, manage, get = readMetrics) {
  const list = catalog();
  if (manage) return { ...view, catalog: list };
  const cards = view.items.filter((i) => i.type === "metric");
  if (!cards.length) return view;
  const sources = new Map(list.map((x) => [x.id, x.href]));
  const ids = [...new Set(cards.map((i) => i.value).filter((id) => sources.has(id)))];
  const results = ids.length ? await get(ids).catch(() => ({})) : {};
  for (const card of cards) {
    card.href = sources.get(card.value);
    const fields = results?.[card.value];
    card.stats =
      card.href && Array.isArray(fields)
        ? fields
            .filter(
              (f) =>
                Array.isArray(f) &&
                f.length === 2 &&
                typeof f[0] === "string" &&
                f[0].length <= 25 &&
                Number.isFinite(f[1]),
            )
            .slice(0, 4)
        : [];
  }
  return view;
}
