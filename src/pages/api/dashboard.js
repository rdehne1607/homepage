import { getToken } from "next-auth/jwt";

import { active } from "../../../homelab/session.mjs";
import { change, edit, Failure, read, requireThat, visible } from "../../../homelab/store.mjs";
import { populate } from "../../../homelab/widgets.mjs";

import { withAuth } from "utils/auth";

async function dashboard(req, res) {
  res.setHeader("Cache-Control", "private, no-store");
  if (process.env.HOMELAB_SCIM !== "true") return res.status(404).end();
  try {
    const token = await getToken({ req, secret: process.env.NEXTAUTH_SECRET, secureCookie: true });
    requireThat(token?.sub && token.provider === "homepage-oidc", 401);
    requireThat(await active(token), 401);
    const manage = req.query.manage === "1" || req.method !== "GET";
    const editor = process.env.HOMELAB_EDITOR === "true";
    requireThat(!manage || editor, 403);
    if (req.method === "GET") {
      const result = visible(await read(), token.sub, manage);
      if (!editor) result.admin = false;
      return res.json(await populate(result, manage));
    }
    requireThat(req.method === "POST", 405);
    requireThat(
      req.headers.origin === process.env.NEXTAUTH_URL && req.headers["content-type"] === "application/json",
      403,
    );
    return res.json(await populate(await change((data) => edit(data, token.sub, req.body)), true));
  } catch (error) {
    return res
      .status(error.status || 503)
      .json({ error: error instanceof Failure ? error.message : "Dashboard unavailable" });
  }
}
export default withAuth(dashboard);
