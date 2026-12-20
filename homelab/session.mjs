// Only the server reads this grant from NextAuth's encrypted HttpOnly cookie.
// Never include it in the public session callback or any dashboard response.
async function post(action, fields) {
  const issuer = process.env.HOMEPAGE_OIDC_ISSUER?.replace(/\/+$/, "");
  if (!issuer?.startsWith("https://") || !process.env.HOMEPAGE_OIDC_CLIENT_SECRET) throw Error("Missing OIDC settings");
  return fetch(issuer + "/protocol/openid-connect/" + action, {
    method: "POST",
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(5000),
    body: new URLSearchParams({
      client_id: process.env.HOMEPAGE_OIDC_CLIENT_ID,
      client_secret: process.env.HOMEPAGE_OIDC_CLIENT_SECRET,
      ...fields,
    }),
  });
}
export async function active(token) {
  if (!token?.grant || !token.sub || token.client !== process.env.HOMEPAGE_OIDC_CLIENT_ID) return false;
  const response = await post("token/introspect", { token: token.grant, token_type_hint: "refresh_token" });
  if (!response.ok) throw Error("Session check unavailable");
  const status = await response.json();
  return status.active === true && status.sub === token.sub && status.client_id === token.client;
}
export async function end(token) {
  if (!token?.grant || token.client !== process.env.HOMEPAGE_OIDC_CLIENT_ID) return;
  const response = await post("logout", { refresh_token: token.grant });
  if (!response.ok) throw Error("Keycloak logout unavailable");
}
