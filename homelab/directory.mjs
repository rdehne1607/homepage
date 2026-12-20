import { randomUUID } from "node:crypto";
import { requireThat as ensure, Failure } from "./store.mjs";

const uri = "urn:ietf:params:scim:";
const kindOf = (kind) => (kind === "Users" ? "User" : "Group");
const schema = (kind) => uri + "schemas:core:2.0:" + kindOf(kind);
const fields = { Users: ["userName", "externalId"], Groups: ["displayName", "externalId"] };
const text = (v) => typeof v === "string" && v.trim() && v.length <= 256;
function patch(row, body, kind) {
  ensure(Array.isArray(body.Operations) && body.Operations.length);
  for (const action of body.Operations) {
    const op = action.op?.toLowerCase(),
      p = action.path,
      v = action.value;
    ensure(["add", "replace", "remove"].includes(op));
    if (!p && op !== "remove" && v && typeof v === "object") {
      patch(row, { Operations: Object.entries(v).map(([path, value]) => ({ op, path, value })) }, kind);
    } else if (p === "externalId") {
      ensure(op !== "remove" && v === row.externalId, 409, "Identity cannot be reassigned");
    } else if (kind === "Groups") {
      const filter = /^members\[value eq "([^"]+)"\]$/i.exec(p);
      if (filter && op === "remove") row.members = row.members.filter((m) => m.value !== filter[1]);
      else if (p === "members") {
        if (op === "remove") row.members = [];
        else {
          ensure(Array.isArray(v));
          row.members = op === "add" ? [...row.members, ...v] : v;
        }
      } else {
        ensure(p === "displayName" && op !== "remove");
        row.displayName = v;
      }
    } else {
      ensure(op !== "remove");
      if (p === "emails[primary eq true].value") row.emails = v ? [{ value: v, primary: true }] : [];
      else if (["name.givenName", "name.familyName"].includes(p)) row.name = { ...row.name, [p.slice(5)]: v };
      else {
        ensure(["active", "userName", "displayName", "name", "emails"].includes(p));
        row[p] = v;
      }
    }
  }
}
export function directory(data, method, kind, id, query, body = {}) {
  if (kind === "ServiceProviderConfig" && method === "GET")
    return {
      schemas: [uri + "schemas:core:2.0:ServiceProviderConfig"],
      patch: { supported: true },
      filter: { supported: true, maxResults: 200 },
      bulk: { supported: false, maxOperations: 0, maxPayloadSize: 0 },
      changePassword: { supported: false },
      sort: { supported: false },
      etag: { supported: false },
      authenticationSchemes: [{ type: "oauthbearertoken", name: "Bearer", description: "Keycloak provisioning" }],
    };
  ensure(["Users", "Groups"].includes(kind), 404);
  const rows = data[kind],
    attr = fields[kind][0],
    current = rows.find((r) => r.id === id);
  if (id) ensure(current, 404);
  if (method === "GET") {
    if (id) return current;
    let result = rows;
    if (query.has("filter")) {
      const match = /^(\w+)\s+eq\s+("(?:[^"\\]|\\.)*")$/i.exec(query.get("filter"));
      ensure(match && fields[kind].includes(match[1]), 400, "Unsupported filter");
      const value = JSON.parse(match[2]);
      result = rows.filter((r) => r[match[1]] === value);
    }
    const start = Number(query.get("startIndex") ?? 1),
      count = Math.min(200, Number(query.get("count") ?? 100));
    ensure(Number.isInteger(start) && start > 0 && Number.isInteger(count) && count >= 0);
    const Resources = result.slice(start - 1, start - 1 + count);
    return {
      schemas: [uri + "api:messages:2.0:ListResponse"],
      totalResults: result.length,
      itemsPerPage: Resources.length,
      startIndex: start,
      Resources,
    };
  }
  if (method === "DELETE" && current) {
    rows.splice(rows.indexOf(current), 1);
    if (kind === "Users") for (const g of data.Groups) g.members = g.members.filter((m) => m.value !== id);
    if (kind === "Groups") for (const i of data.items) i.groups = i.groups.filter((g) => g !== id);
    return null;
  }
  ensure(method === "POST" ? !id : !!id && ["PUT", "PATCH"].includes(method), 405);
  ensure(body && typeof body === "object" && !("password" in body));
  const row = {
    id: id || randomUUID(),
    schemas: [schema(kind)],
    externalId: current?.externalId ?? body.externalId,
    ...(kind === "Users" ? { active: true } : { members: [] }),
  };
  if (method === "PATCH") {
    Object.assign(row, structuredClone(current));
    patch(row, body, kind);
  } else {
    if (body.externalId !== undefined) ensure(row.externalId === body.externalId, 409);
    for (const k of kind === "Users"
      ? ["userName", "active", "emails", "name", "displayName"]
      : ["displayName", "members"])
      if (Object.hasOwn(body, k)) row[k] = body[k];
  }
  ensure(text(row[attr]) && text(row.externalId));
  ensure(
    !rows.some(
      (r) => r !== current && (r.externalId === row.externalId || r[attr].toLowerCase() === row[attr].toLowerCase()),
    ),
    409,
    "Duplicate identity",
  );
  if (kind === "Users") {
    ensure(typeof row.active === "boolean");
    if (Array.isArray(row.emails)) row.emails = row.emails.filter((e) => e.value !== "");
    if (row.emails) ensure(Array.isArray(row.emails) && row.emails.every((e) => text(e.value)));
  } else {
    ensure(Array.isArray(row.members));
    row.members = [...new Set(row.members.map((m) => m.value))].map((value) => {
      ensure(
        data.Users.some((u) => u.id === value),
        400,
        "Unknown member",
      );
      return { value };
    });
  }
  if (current) rows[rows.indexOf(current)] = row;
  else rows.push(row);
  return row;
}
export function errorBody(e) {
  return {
    schemas: [uri + "api:messages:2.0:Error"],
    status: String(e.status ?? 500),
    detail: e instanceof Failure ? e.message : "Provisioning failed",
  };
}
