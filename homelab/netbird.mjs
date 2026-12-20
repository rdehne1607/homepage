// The signal and relay gauges overlap. Never add them to derive a device count.
const gauges = new Map([
  ["signal_active_peers", "Signal peers"],
  ["relay_peers", "Relay peers"],
  ["relay_peers_active", "Relay active"],
  ["relay_peers_idle", "Relay idle"],
]);

export function netbirdGauges(text) {
  const values = new Map();
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    const name = line.split(/[\s{]/, 1)[0];
    if (!gauges.has(name)) continue;
    // The optional timestamp is separate from the sample. Never return labels.
    const match = line.match(/^[\w:]+(?:\{.*\})?\s+([^\s]+)(?:\s+[+-]?\d+)?$/);
    const value = Number(match?.[1]);
    if (!Number.isSafeInteger(value) || value < 0 || values.has(name)) {
      throw Error("Invalid or ambiguous NetBird gauge");
    }
    values.set(name, value);
  }
  if (!values.size) throw Error("NetBird counters unavailable");
  return Array.from(gauges, ([key, label]) => (values.has(key) ? [label, values.get(key)] : null)).filter(Boolean);
}

export async function netbirdManagement(get) {
  const [peers, users] = await Promise.all([get("/api/peers"), get("/api/users?service_user=false")]);
  if (!Array.isArray(peers) || !Array.isArray(users) || peers.some((p) => typeof p.connected !== "boolean")) {
    throw Error("Invalid NetBird management response");
  }
  return [
    ["Online", peers.filter((p) => p.connected).length],
    ["Total peers", peers.length],
    ["Login expired", peers.filter((p) => p.login_expired === true).length],
    ["Users", users.filter((u) => u.is_service_user === false).length],
  ];
}

let scrape;
// Standalone NetBird on the single-node site. Neither the browser nor Valkey sets the destination.
export function readNetbird(request = fetch) {
  const host = process.env.HOMEPAGE_NETBIRD_METRICS;
  if (!/^[a-z0-9][a-z0-9-]*-homepage-netbird$/.test(host)) throw Error("Invalid metrics service");
  if (scrape?.host === host && scrape.until > Date.now()) return scrape.data;
  const data = (async () => {
    const res = await request("http://" + host + ":9090/metrics", {
      redirect: "error",
      signal: AbortSignal.timeout(3500),
      headers: { Accept: "text/plain" },
    });
    if (!res.ok) throw Error("NetBird metrics unavailable");
    return { netbird: netbirdGauges(await res.text()) };
  })();
  scrape = { host, until: Date.now() + 15000, data };
  return data;
}
