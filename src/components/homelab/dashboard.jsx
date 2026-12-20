import BookmarksGroup from "components/bookmarks/group";
import Widget from "components/widgets/widget";
import { signOut } from "next-auth/react";
import Head from "next/head";
import { useState } from "react";
import useSWR from "swr";

import styles from "./dashboard.module.css";

const types = {
  metric: ["Application widget", "Application", ""],
  bookmark: ["Bookmark", "HTTPS address", "https://"],
  service: ["Service tile", "HTTPS address", "https://"],
  datetime: ["Clock", "Time zone", "Australia/Perth"],
  greeting: ["Message", "Text", "Welcome home"],
  search: ["Web search", "Provider", "duckduckgo"],
};
async function load(url, body) {
  const res = await fetch(
    url,
    body
      ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
      : { cache: "no-store" },
  );
  if (res.status === 401 || res.redirected) {
    await signOut({ callbackUrl: "/auth/signin?autologin=0" });
    throw Error("Session ended");
  }
  if (!res.ok)
    throw Error(
      res.status === 403
        ? "Your account does not have access."
        : (await res.json().catch(() => ({}))).error || "Sign in again to refresh access.",
    );
  return res.json();
}
function Editor({ item, groups, save, cancel, catalog }) {
  const [type, setType] = useState(item?.type || "bookmark");
  return (
    <form
      className={styles.edit}
      onSubmit={(ev) => {
        ev.preventDefault();
        const f = new FormData(ev.currentTarget);
        save({
          op: "save",
          id: item?.id,
          type,
          title: f.get("title"),
          value: f.get("value"),
          groups: f.getAll("groups"),
        });
      }}
    >
      <h2>{item?.id ? "Edit entry" : "Add an entry"}</h2>
      <label>
        Type
        <select value={type} onChange={(e) => setType(e.target.value)}>
          {Object.entries(types)
            .filter(([k]) => k !== "metric" || catalog?.length)
            .map(([k, v]) => (
              <option key={k} value={k}>
                {v[0]}
              </option>
            ))}
        </select>
      </label>
      <label>
        Title
        <input name="title" required maxLength="80" defaultValue={item?.title} />
      </label>
      <label>
        {types[type][1]}
        {type === "metric" ? (
          <select name="value" required defaultValue={item?.type === "metric" ? item.value : ""}>
            <option value="" disabled>
              Choose an application
            </option>
            {catalog.map((x) => (
              <option value={x.id} key={x.id}>
                {x.title}
              </option>
            ))}
          </select>
        ) : type === "search" ? (
          <select name="value" defaultValue={item?.value || "duckduckgo"}>
            {["duckduckgo", "google", "bing"].map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
        ) : (
          <input
            key={type}
            name="value"
            required
            maxLength="1024"
            type={["bookmark", "service"].includes(type) ? "url" : "text"}
            defaultValue={type === item?.type ? item.value : types[type][2]}
          />
        )}
      </label>
      <fieldset>
        <legend>Visible to members of any selected group</legend>
        {groups.map((g) => (
          <label key={g.id}>
            <input name="groups" type="checkbox" value={g.id} defaultChecked={item?.groups?.includes(g.id)} />{" "}
            {g.displayName}
          </label>
        ))}
      </fieldset>
      <button type="submit">Save entry</button>{" "}
      <button type="button" onClick={cancel}>
        Cancel
      </button>
    </form>
  );
}
function Card({ item }) {
  const { type, title, value } = item;
  if (type === "metric")
    return (
      <a className={styles.tile} href={item.href} rel="noreferrer">
        <strong className={styles.appTitle}>
          {title} <span aria-hidden="true">↗</span>
        </strong>
        {item.stats?.length ? (
          <dl className={styles.stats}>
            {item.stats.map(([label, count]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{count.toLocaleString("en-AU", { maximumFractionDigits: 1 })}</dd>
              </div>
            ))}
          </dl>
        ) : (
          <span>Statistics unavailable</span>
        )}
      </a>
    );
  if (type === "service")
    return (
      <a className={styles.tile} href={value} rel="noreferrer">
        <strong>{title}</strong>
        <span>{new URL(value).hostname} ↗</span>
      </a>
    );
  const options =
    type === "datetime"
      ? { format: { timeZone: value, dateStyle: "medium", timeStyle: "short" }, locale: "en-AU" }
      : type === "search"
        ? { provider: value }
        : { text: value };
  return (
    <section className={styles.tile}>
      <strong>{title}</strong>
      <Widget widget={{ type, options }} />
    </section>
  );
}
export default function Homelab() {
  const [manage, setManage] = useState(false),
    [editing, setEditing] = useState(null),
    [notice, setNotice] = useState("");
  const url = "/api/dashboard" + (manage ? "?manage=1" : "");
  const { data, error, mutate } = useSWR(url, (key) => load(key), {
    refreshInterval: 15000,
    shouldRetryOnError: false,
  });
  async function save(body) {
    try {
      await mutate(await load(url, { ...body, version: data.version }), false);
      setEditing(null);
      setNotice("");
    } catch (e) {
      setNotice(e.message);
    }
  }
  const links = data?.items.filter((i) => i.type === "bookmark") || [];
  return (
    <main className={styles.shell}>
      <Head>
        <title>Homepage · Homelab</title>
      </Head>
      <div className={styles.inner}>
        <header>
          <div>
            <span>HOMEPAGE</span>
            <h1>{manage ? "Manage homepage" : "Home"}</h1>
          </div>
          <nav>
            {data?.admin && (
              <button
                onClick={() => {
                  setManage(!manage);
                  setEditing(null);
                  setNotice("");
                }}
              >
                {manage ? "View dashboard" : "Manage"}
              </button>
            )}
            <button onClick={() => signOut({ callbackUrl: "/auth/signin?autologin=0" })}>Sign out</button>
          </nav>
        </header>
        {error ? (
          <p role="alert">{error.message}</p>
        ) : !data ? (
          <p>Loading your dashboard…</p>
        ) : manage ? (
          <>
            <p>Entries are shared with the Keycloak groups you select.</p>
            {editing ? (
              <Editor
                key={editing.id || "new"}
                item={editing}
                groups={data.groups}
                catalog={data.catalog}
                save={save}
                cancel={() => setEditing(null)}
              />
            ) : (
              <button onClick={() => setEditing({})}>＋ Add widget or bookmark</button>
            )}
            {notice && <p role="alert">{notice}</p>}
            {data.items.map((i) => (
              <section key={i.id} className={styles.row}>
                <div>
                  <strong>{i.title}</strong>
                  <p>
                    {types[i.type][0]} ·{" "}
                    {data.groups
                      .filter((g) => i.groups.includes(g.id))
                      .map((g) => g.displayName)
                      .join(", ") || "Hidden"}
                  </p>
                </div>
                <button onClick={() => setEditing(i)}>Edit</button>
                <button
                  onClick={() => {
                    if (window.confirm("Delete " + i.title + "?")) save({ op: "delete", id: i.id });
                  }}
                >
                  Delete
                </button>
              </section>
            ))}
          </>
        ) : (
          <>
            <p>Signed in as {data.name}</p>
            {!data.items.length && <p>There are no entries for your groups yet.</p>}
            <div className={styles.grid}>
              {data.items
                .filter((i) => i.type !== "bookmark")
                .map((item) => (
                  <Card item={item} key={item.id} />
                ))}
            </div>
            {links.length > 0 && (
              <BookmarksGroup
                disableCollapse
                layout={{ style: "row", columns: 3 }}
                bookmarks={{
                  name: "Bookmarks",
                  bookmarks: links.map((i) => ({ name: i.title, href: i.value, abbr: i.title.slice(0, 2) })),
                }}
              />
            )}
          </>
        )}
      </div>
    </main>
  );
}
