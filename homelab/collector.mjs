import { createServer } from "node:http";

import { createRemoteJWKSet, jwtVerify } from "jose";

import { collect } from "./metrics.mjs";

const issuer = process.env.WIDGET_ISSUER;
const sources = JSON.parse(process.env.WIDGET_SOURCES);
if (new URL(issuer).protocol !== "https:" || !Object.keys(sources).length) throw Error("Invalid configuration");
const keys = createRemoteJWKSet(new URL(issuer + "/protocol/openid-connect/certs"));
const cache = new Map();
function stats(id) {
  const previous = cache.get(id);
  if (previous?.until > Date.now()) return previous.promise;
  const promise = collect(id, sources[id]).catch((e) => {
    // Never log tokens, response bodies, URLs, request headers or query parameters.
    console.warn("Widget unavailable", id, /^Upstream status [0-9]{3}$/.test(e.message) ? e.message : e.name);
    return [];
  });
  cache.set(id, { until: Date.now() + 30000, promise });
  return promise;
}
createServer(async (req, res) => {
  const finish = (status, data = {}) => {
    res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    res.end(JSON.stringify(data));
  };
  if (req.method !== "GET") return finish(405);
  if (req.url === "/ready") return finish(200);
  if (!req.url.startsWith("/v1/metrics?")) return finish(404);
  try {
    const raw = req.headers.authorization?.match(/^Bearer (\S+)$/)?.[1];
    const { payload } = await jwtVerify(raw, keys, {
      algorithms: ["RS256"],
      issuer,
      audience: "homepage-metrics",
      requiredClaims: ["exp", "iat", "sub"],
    });
    if (
      payload.azp !== process.env.WIDGET_CLIENT_ID ||
      payload.sub !== process.env.WIDGET_SUBJECT ||
      !payload.scope?.split(" ").includes("homepage.metrics")
    )
      return finish(403);
  } catch {
    return finish(401);
  }
  try {
    const ids = [...new Set(new URL(req.url, "http://localhost").searchParams.get("ids").split(","))];
    if (ids.some((id) => !Object.hasOwn(sources, id))) return finish(400);
    const records = await Promise.all(ids.map(async (id) => [id, await stats(id)]));
    return finish(200, Object.fromEntries(records));
  } catch {
    return finish(400);
  }
}).listen(9080, "0.0.0.0");
