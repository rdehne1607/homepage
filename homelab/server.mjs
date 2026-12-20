import { timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import { directory, errorBody } from "./directory.mjs";
import { Failure, change, db, read, requireThat } from "./store.mjs";

if (!process.env.SCIM_TOKEN || process.env.SCIM_TOKEN.length < 32) throw Error("Missing SCIM credential");
const expected = Buffer.from("Bearer " + process.env.SCIM_TOKEN);
createServer(async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "application/scim+json");
  try {
    if (req.url === "/ready" && req.method === "GET") {
      await db().ping();
      return res.end("{}");
    }
    const auth = Buffer.from(req.headers.authorization || "");
    requireThat(auth.length === expected.length && timingSafeEqual(auth, expected), 401, "Unauthorized");
    const url = new URL(req.url, "http://localhost");
    const match = /^\/scim\/v2\/(Users|Groups|ServiceProviderConfig)(?:\/([0-9a-f-]+))?\/?$/.exec(url.pathname);
    requireThat(match, 404);
    const [, kind, id] = match;
    let body;
    if (["POST", "PUT", "PATCH"].includes(req.method)) {
      requireThat(/^application\/(scim\+)?json(;|$)/i.test(req.headers["content-type"] || ""), 415);
      const chunks = [];
      let length = 0;
      for await (const chunk of req) {
        length += chunk.length;
        requireThat(length <= 524288, 413);
        chunks.push(chunk);
      }
      try {
        body = JSON.parse(Buffer.concat(chunks).toString());
      } catch {
        throw new Failure(400, "Invalid JSON");
      }
    }
    const perform = (data) => directory(data, req.method, kind, id, url.searchParams, body);
    const result = req.method === "GET" ? perform(await read()) : await change(perform);
    if (req.method === "POST") {
      res.statusCode = 201;
      res.setHeader("Location", "/scim/v2/" + kind + "/" + result.id);
    }
    if (!result) {
      res.statusCode = 204;
      return res.end();
    }
    res.end(JSON.stringify(result));
  } catch (e) {
    res.statusCode = e instanceof Failure ? e.status : 500;
    console.warn("SCIM", req.method, res.statusCode);
    res.end(JSON.stringify(errorBody(e)));
  }
}).listen(8787, "0.0.0.0");
