import { randomUUID } from "node:crypto";

import Redis from "ioredis";

import { catalog } from "./widgets.mjs";

const key = "homepage:v1";
export function db() {
  if (!process.env.VALKEY_PASSWORD || !process.env.VALKEY_HOST) throw Error("Valkey is required");
  return (globalThis.homepageDB ??= new Redis({
    host: process.env.VALKEY_HOST,
    password: process.env.VALKEY_PASSWORD,
    connectTimeout: 3000,
    commandTimeout: 4000,
    maxRetriesPerRequest: 1,
  }));
}
export function blank() {
  return { Users: [], Groups: [], items: [], bindings: {}, version: 0 };
}
export async function read() {
  return JSON.parse(await db().get(key)) ?? blank();
}
// Compare-and-swap the small household directory and dashboard in one transaction.
// A concurrent revocation forces every re-tried edit to re-authorize.
export async function change(fn) {
  for (let attempt = 0; attempt < 10; attempt++) {
    const old = await db().get(key);
    const data = JSON.parse(old) ?? blank();
    const result = fn(data);
    if (
      await db().eval(
        "if (redis.call('get',KEYS[1]) or '') ~= ARGV[1] then return 0 end; redis.call('set',KEYS[1],ARGV[2]); return 1",
        1,
        key,
        old ?? "",
        JSON.stringify(data),
      )
    )
      return result;
  }
  throw new Failure(409, "Retry this change");
}
export class Failure extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
export function requireThat(ok, status = 400, message = "Invalid request") {
  if (!ok) throw new Failure(status, message);
}
export function access(data, sub) {
  const user = data.Users.find((u) => u.externalId === sub && u.active === true);
  requireThat(user, 403, "This account is not provisioned");
  const groups = data.Groups.filter((g) => g.members.some((m) => m.value === user.id));
  return {
    user,
    groups,
    admin: groups.some((g) => g.externalId === process.env.ADMIN_GROUP_ID && !!process.env.ADMIN_GROUP_ID),
  };
}
export function visible(data, sub, manage = false) {
  const { groups, user, admin } = access(data, sub);
  if (manage) requireThat(admin, 403);
  const items = data.items.filter((x) => manage || x.groups.some((id) => groups.some((g) => g.id === id)));
  return {
    name: user.userName,
    admin,
    version: data.version,
    items: manage ? items : items.map(({ id, type, title, value }) => ({ id, type, title, value })),
    ...(manage ? { groups: data.Groups.map(({ id, displayName }) => ({ id, displayName })) } : {}),
  };
}
export function edit(data, sub, body) {
  requireThat(access(data, sub).admin, 403);
  requireThat(body.version === data.version, 409, "The dashboard changed. Refresh and retry.");
  const { id, type, title, value, groups, op } = body;
  const idx = data.items.findIndex((i) => i.id === id);
  if (id) requireThat(idx >= 0, 404);
  if (op === "delete") {
    requireThat(idx >= 0, 404);
    data.items.splice(idx, 1);
  } else {
    requireThat(op === "save" && ["bookmark", "datetime", "greeting", "search", "service", "metric"].includes(type));
    requireThat(typeof title === "string" && title.trim() && title.length <= 80);
    requireThat(typeof value === "string" && value.length <= 1024);
    requireThat(
      Array.isArray(groups) && groups.length && groups.every((g) => data.Groups.some((group) => group.id === g)),
      400,
      "Choose at least one current group",
    );
    if (["bookmark", "service"].includes(type)) {
      requireThat(URL.canParse(value));
      const url = new URL(value);
      requireThat(
        url.protocol === "https:" && !url.username && !url.password,
        400,
        "Use an HTTPS address without credentials",
      );
    }
    if (type === "metric")
      requireThat(
        catalog().some((entry) => entry.id === value),
        400,
        "Choose a configured widget",
      );
    if (type === "datetime") {
      try {
        new Intl.DateTimeFormat("en", { timeZone: value });
      } catch {
        throw new Failure(400, "Use a valid time zone");
      }
    }
    if (type === "search") requireThat(["google", "duckduckgo", "bing"].includes(value));
    const item = { id: id || randomUUID(), type, title: title.trim(), value, groups: [...new Set(groups)] };
    if (idx >= 0) data.items[idx] = item;
    else data.items.push(item);
  }
  data.version++;
  return visible(data, sub, true);
}
