# Homelab mode

This fork adds an opt-in group dashboard. The implementation and tests were prepared with OpenAI Codex assistance. It is maintained independently of upstream Homepage.

Use Node 24 and pnpm 10.34.10. Run `pnpm exec vitest run src/homelab.test.js` after dependency installation. Run `homelab/image.sh` from a trusted checkout to build the standalone image. Do not use a personal configuration directory as a build context.

Run Valkey with authentication, persistence, no eviction and private network access. Set VALKEY_HOST and VALKEY_PASSWORD on each process. Start a private instance with `node homelab/server.mjs` and a dedicated SCIM_TOKEN of at least 32 characters. Only the identity provider should be able to contact port 8787. Configure outbound provisioning at /scim/v2 with that bearer credential and sync Users and Groups. Send the OIDC subject as the user externalId. Send the Keycloak group ID as each group externalId. This implementation accepts the Keycloak outbound provider's filter and patch subset. It supports direct group memberships.

Run separate viewer and editor instances using the normal server entrypoint. Set HOMELAB_SCIM=true, HOMEPAGE_AUTH_ENABLED=true, HOMEPAGE_ALLOWED_HOSTS to the instance hostname, NEXTAUTH_URL to its HTTPS origin without a trailing slash, an independent random NEXTAUTH_SECRET, HOMEPAGE_OIDC_ISSUER, HOMEPAGE_OIDC_CLIENT_ID and HOMEPAGE_OIDC_CLIENT_SECRET. Each confidential client requires its exact /api/auth/callback/homepage-oidc callback, authorization code and S256 PKCE. Set HOMELAB_EDITOR=true and ADMIN_GROUP_ID to the immutable administrator group externalId only on the private editor.

Use Manage to create or edit an entry and select at least one group. Viewers see the union of their groups. An unassigned or deleted group never grants access. Membership changes apply on the next request. The dashboard refreshes every 15 seconds. Entry visibility does not grant access to the linked service. This mode uses an allowlist of local widgets and disables upstream service proxy APIs. The Valkey document is intended for small household directories. Back up Valkey before upgrades.

## Application widgets

The widget work, including the Node collector, dashboard changes and tests, was prepared with OpenAI Codex assistance for this fork. Run `pnpm exec vitest run src/homelab*.test.*` and the normal production build. The container includes the collector dependencies.

Use a private process running `node homelab/collector.mjs` on port 9080. Set WIDGET_ISSUER, WIDGET_CLIENT_ID and WIDGET_SUBJECT to the HTTPS Keycloak realm, a dedicated confidential client with only service accounts enabled, and its service account subject. Grant the client the homepage.metrics scope with audience homepage-metrics. The collector verifies the signed token, issuer, audience, expiry, scope, authorized party and subject. Only permit the viewer and editor workloads to connect. Never expose this port to browsers.

WIDGET_SOURCES is a JSON object indexed by deployment ID. Each value contains type, url and auth. Native client credentials use auth oauth with client, scope and resource fields, an HTTPS API URL and the corresponding WIDGET_KEY_ credential in the environment. The suffix is the uppercase deployment ID with hyphens replaced by underscores. Both the issuer and audience need to be supported by the receiving fork. Existing installations can use the explicit application adapters in metrics.mjs. A failed OAuth request never retries using an API key.

Set HOMELAB_WIDGETS on the viewer and editor to a JSON array of id, title and href records. Set WIDGET_CLIENT_ID, WIDGET_CLIENT_SECRET and WIDGET_COLLECTOR for server-side calls. Never put a backend key or native client secret on either web process. Editors choose sources from the catalog. Each request selects cards by active group membership before fetching counts. Only numeric totals and labels are returned. Failures keep the link usable and display a statistics warning. The cache holds aggregate data for 30 seconds.

### NetBird

The homelab dashboard supports two NetBird sources. This addition and its tests were prepared with OpenAI Codex assistance.

- For one self-hosted server, set HOMEPAGE_NETBIRD_METRICS to a private Kubernetes service named `<release>-homepage-netbird` and configure only the netbird entry in HOMELAB_WIDGETS. Only the authenticated web workloads should have network access to the deployment's TCP port 9090. The server reads /metrics after the group check, caches the counts for 15 seconds and never exposes Prometheus labels. This option requires no NetBird API key. Signal peers and relay peers can overlap. Relay active and relay idle describe relay activity, not a count of distinct users. Missing counters are omitted.
- In the full collector, choose type netbird and auth prometheus for the same gauges. Alternatively use auth oauth with an HTTPS management server that accepts the configured issuer, client, resource and scopes. The reader uses GET /api/peers and GET /api/users?service_user=false. It returns online peers, total peers, expired peer logins and the number of human users. The collector does not send peer records or user details to the dashboard or fall back on a different credential.

The standalone mode takes precedence when configured. Remove HOMEPAGE_NETBIRD_METRICS when switching to the full collector. Neither option changes the upstream YAML widget or its personal access token configuration.

For the homelab Keycloak deployment, each frontend needs its own confidential client and online refresh grant. NextAuth keeps the grant in its encrypted HttpOnly session cookie. The dashboard checks the grant with the issuer on each request. Sign out ends the associated Keycloak session. Other open dashboards check again on their next poll. Enable HOMEPAGE_OIDC_AUTO_LOGIN only where automatic sign-in is wanted.
