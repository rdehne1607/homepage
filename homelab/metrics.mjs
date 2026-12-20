import { bearer } from "./widgets.mjs";

const managers = {
  radarr: ["movie", "Movies"],
  sonarr: ["series", "Series"],
  lidarr: ["artist", "Artists"],
  readarr: ["book", "Books"],
};
function number(value) {
  if (!["string", "number"].includes(typeof value) || String(value).trim() === "" || !Number.isFinite(Number(value)))
    throw Error("Missing measurement");
  return Number(value);
}
const fields = (values) => Object.entries(values).map(([k, v]) => [k, number(v)]);
const count = (rows) => {
  if (!Array.isArray(rows)) throw Error("Expected list");
  return rows.length;
};
export async function measure(type, get) {
  if (Object.hasOwn(managers, type)) {
    const [path, label] = managers[type];
    const base = ["sonarr", "radarr"].includes(type) ? "/api/v3/" : "/api/v1/";
    const [items, queue, missing] = await Promise.all([
      get(base + path),
      get(base + "queue?page=1&pageSize=1"),
      type === "radarr" ? null : get(base + "wanted/missing?page=1&pageSize=1"),
    ]);
    return fields({
      [label]: count(items),
      Wanted:
        type === "radarr"
          ? items.filter((x) => x.monitored && !x.hasFile && x.isAvailable).length
          : missing.totalRecords,
      Queued: queue.totalRecords,
    });
  }
  switch (type) {
    case "prowlarr": {
      const { indexers } = await get("/api/v1/indexerstats");
      return fields({
        Indexers: count(indexers),
        Queries: indexers.reduce((v, x) => v + number(x.numberOfQueries), 0),
        Grabs: indexers.reduce((v, x) => v + number(x.numberOfGrabs), 0),
      });
    }
    case "bazarr": {
      const [m, e] = await Promise.all(
        ["movies", "episodes"].map((x) => get("/api/" + x + "/wanted?start=0&length=1")),
      );
      return fields({ "Movies missing": m.total, "Episodes missing": e.total });
    }
    case "jellyfin": {
      const c = await get("/Items/Counts");
      return fields({ Movies: c.MovieCount, Series: c.SeriesCount, Episodes: c.EpisodeCount });
    }
    case "nextcloud": {
      const { nextcloud: n } = (await get("/ocs/v2.php/apps/serverinfo/api/v1/info?format=json")).ocs.data;
      return fields({ Files: n.storage.num_files, Shares: n.shares.num_shares });
    }
    case "ombi": {
      const c = await get("/api/v1/Request/count");
      return fields({ Pending: c.pending, Approved: c.approved, Available: c.available });
    }
    case "technitium": {
      const { stats: s } = (await get("/api/dashboard/stats/get?type=LastHour&utc=true")).response;
      return fields({ "Queries · 1h": s.totalQueries, Cached: s.totalCached, Failures: s.totalServerFailure });
    }
    case "sabnzbd": {
      const { queue: q } = await get("/api?mode=queue&output=json&limit=1");
      return fields({ Queued: q.noofslots, "GiB left": number(q.mbleft) / 1024, "MiB/s": number(q.kbpersec) / 1024 });
    }
    case "qbittorrent": {
      const t = await get("/api/v2/transfer/info");
      return fields({
        "Down MiB/s": number(t.dl_info_speed) / 1048576,
        "Up MiB/s": number(t.up_info_speed) / 1048576,
        "Uploaded GiB": number(t.up_info_data) / 1073741824,
      });
    }
    case "traefik": {
      const { http } = await get("/api/overview");
      return fields({ Routers: http.routers.total, Services: http.services.total, Middleware: http.middlewares.total });
    }
    case "netbird": {
      const text = await get("/metrics");
      const gauge = (k) =>
        number(
          text
            .split("\n")
            .find((l) => l.startsWith(k + " ") || l.startsWith(k + "{"))
            ?.split(" ")
            .at(-1),
        );
      return fields({
        Connected: gauge("signal_active_peers"),
        Relayed: gauge("relay_peers"),
        Active: gauge("relay_peers_active"),
      });
    }
    default:
      throw Error("Unconfigured application");
  }
}

const cookies = new Map();
export async function collect(id, source, env = process.env, request = fetch) {
  const { type, url, auth } = source;
  const origin = new URL(url);
  const key = env["WIDGET_KEY_" + id.replaceAll("-", "_").toUpperCase()];
  const headers = { Accept: "application/json" };
  const options = { redirect: "error", signal: AbortSignal.timeout(4400), headers };
  if (auth === "oauth") {
    if (origin.protocol !== "https:") throw Error("HTTPS required for native OAuth");
    const access = await bearer(
      { issuer: env.WIDGET_ISSUER, client: source.client, secret: key, scope: source.scope, resource: source.resource },
      request,
    );
    headers.Authorization = "Bearer " + access;
  } else if (auth !== "prometheus" && auth !== "overview") {
    if (!key) throw Error("No credential");
    if (auth === "qb") {
      headers.Referer = origin.origin + "/";
      if (!cookies.has(id)) {
        const r = await request(origin.origin + "/api/v2/auth/login", {
          ...options,
          method: "POST",
          body: new URLSearchParams({ username: "admin", password: key }),
        });
        const cookie = r.headers.get("set-cookie")?.split(";")[0];
        if (!r.ok || !/^(?:SID|QBT_SID_[0-9]{1,5})=[^;,\s]+$/.test(cookie)) throw Error("Session failed");
        cookies.set(id, cookie);
      }
      headers.Cookie = cookies.get(id);
    } else if (auth === "basic") headers.Authorization = "Basic " + Buffer.from("admin:" + key).toString("base64");
    else if (auth === "token") headers.Authorization = "Bearer " + key;
    else if (auth === "serverinfo") {
      headers["NC-Token"] = key;
      headers["OCS-APIRequest"] = "true";
      headers["X-Forwarded-Proto"] = "https";
    } else if (auth === "jellyfin")
      headers.Authorization =
        'MediaBrowser Client="Homepage", Device="Homepage", DeviceId="metrics", Version="1.0", Token="' + key + '"';
    else if (auth === "ombi") headers.ApiKey = key;
    else if (auth === "apikey") headers["X-Api-Key"] = key;
    else if (auth !== "sab") throw Error("Invalid source");
  }
  const get = async (path) => {
    const endpoint = new URL(path, origin);
    if (endpoint.origin !== origin.origin) throw Error("Invalid destination");
    if (auth === "sab") endpoint.searchParams.set("apikey", key);
    const r = await request(endpoint, options);
    if (!r.ok) {
      if (auth === "qb" && [401, 403].includes(r.status)) cookies.delete(id);
      throw Error("Upstream status " + r.status);
    }
    return type === "netbird" ? r.text() : r.json();
  };
  return measure(type, get);
}
