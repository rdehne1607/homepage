import { describe, expect, it } from "vitest";
import { directory } from "../homelab/directory.mjs";
import { blank, edit, visible } from "../homelab/store.mjs";
describe("SCIM membership and dashboard access", () => {
  it("does not send hidden entries or admin metadata, even with an old session", () => {
    process.env.ADMIN_GROUP_ID = "a";
    const s = blank();
    const call = (method, kind, id, data, query = "") =>
      directory(s, method, kind, id, new URLSearchParams(query), data);
    const user = (externalId) => call("POST", "Users", null, { externalId, userName: externalId });
    const a = user("admin"),
      b = user("viewer");
    expect(() => user("admin")).toThrow();
    call("POST", "Groups", null, { externalId: "a", displayName: "admins", members: [{ value: a.id }] });
    const group = call("POST", "Groups", null, { externalId: "g", displayName: "team" });
    const save = {
      op: "save",
      groups: [group.id],
      title: "Example",
      value: "https://example.org",
      type: "bookmark",
      version: 0,
    };
    expect(() => edit(s, "viewer", save)).toThrow();
    expect(() => edit(s, "admin", { ...save, value: "javascript:alert(1)" })).toThrow();
    edit(s, "admin", save);
    expect(() => edit(s, "admin", save)).toThrow();
    expect(visible(s, "viewer").items).toEqual([]);
    const patch = (op, path, value) => call("PATCH", "Groups", group.id, { Operations: [{ op, path, value }] });
    patch("add", "members", [{ value: b.id }]);
    const result = visible(s, "viewer");
    expect(result.items[0].title).toBe("Example");
    expect(result.items[0].groups).toBeUndefined();
    expect(result.groups).toBeUndefined();
    expect(() => visible(s, "viewer", true)).toThrow();
    patch("remove", 'members[value eq "' + b.id + '"]');
    expect(visible(s, "viewer").items).toHaveLength(0);
    call("DELETE", "Groups", group.id);
    call("POST", "Groups", null, { externalId: "g2", displayName: "team", members: [{ value: b.id }] });
    expect(visible(s, "viewer").items).toHaveLength(0);
    call("PATCH", "Users", a.id, { Operations: [{ op: "replace", path: "active", value: false }] });
    expect(() => visible(s, "admin", true)).toThrow();
    expect(call("GET", "Users", null, null, 'filter=externalId eq "viewer"').Resources[0].id).toEqual(b.id);
  });
});
