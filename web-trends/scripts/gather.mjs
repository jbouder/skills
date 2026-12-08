#!/usr/bin/env node
// Collects candidates for a web-trends run: sites featured by design galleries, and
// recent web platform, library and tooling news. One request per source, in parallel.
//
//   node gather.mjs --out <run dir> [--topic "<focus>"] [--days 14] [--lens design|tech|all]
//                   [--include-seen] [--sources <sources.json>]
//
// Writes <out>/candidates.json and <out>/digest.md. Read the digest, not the JSON.
// Sites and tech already shown in an earlier gallery are left out unless --include-seen.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { USER_AGENT, cleanUrl, clip, decodeEntities, hostOf, loadHistory, parseArgs, siteKey, stripTags } from "./lib.mjs";

const { one, has } = parseArgs(process.argv.slice(2));
if (has("--help") || !one("--out")) {
  console.log('usage: gather.mjs --out <run dir> [--topic "<focus>"] [--days 14] [--lens design|tech|all] [--include-seen] [--sources <file>]');
  process.exit(has("--help") ? 0 : 1);
}

const here = dirname(fileURLToPath(import.meta.url));
const out = resolve(one("--out"));
const days = Number(one("--days", 14));
const lens = one("--lens", "all");
const topic = (one("--topic", "") || "").toLowerCase().trim();
const includeSeen = has("--include-seen");
const config = JSON.parse(readFileSync(resolve(one("--sources", join(here, "..", "assets", "sources.json"))), "utf8"));
const history = loadHistory();
const now = Date.now();

// Hosts that galleries link to for reasons other than "this is a featured site".
const NOT_A_SITE = /(^|\.)(twitter|x|instagram|facebook|linkedin|threads|bsky|youtube|youtu|vimeo|pinterest|dribbble|behance|tiktok|discord|t|telegram|whatsapp|reddit|medium|substack|github|gitlab|figma|notion|mobbin|tally|typeform|gumroad|producthunt|plausible|gmpg|w3|wordpress|google|apple|microsoft|cloudflare|vercel|netlify|stripe|paypal|buymeacoffee|patreon|mailchi|mailchimp|beehiiv|convertkit|streamlinehq|readymag|squarespace|wix|shopify|webflow|framer|awwwards|cssdesignawards|siteinspire|godly|lapa|land-book|refero|saasinterface|nucleoapp|envato|themeforest|creativemarket|unsplash|fonts|gstatic|googleapis|gravatar|wp|jsdelivr|unpkg|cdnjs|archive|wikipedia|amazon|amzn|mzstatic|spotify|soundcloud|calendly|cal|linktr|bit|goo|tinyurl|feedburner|feedly)\.(com|org|net|io|co|app|so|me|ee|ly|gl|tv|be|social|link|design|ninja|website)$/i;
// Paid placements are marked with these in the URL or the tag.
const PLACEMENT = /utm_medium=|[?&]via=|sponsor|partnership|affiliate|rel="[^"]*sponsored/i;

async function get(url) {
  const res = await fetch(url, {
    headers: { "user-agent": USER_AGENT, accept: "text/html,application/xhtml+xml,application/xml,application/json;q=0.9,*/*;q=0.8" },
    redirect: "follow",
    signal: AbortSignal.timeout(25000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

const attr = (tag, name) => {
  const m = tag.match(new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, "i"));
  return m ? decodeEntities(m[2] ?? m[3]) : "";
};

// Every outbound anchor on a page, in page order, with the best label the markup offers.
function outboundLinks(html, pageUrl, { allowPlacements = false, ownLinks = null } = {}) {
  const own = hostOf(pageUrl);
  const ownRoot = own.split(".").slice(-2).join(".");
  const found = [];
  // Attribute values can contain ">", so quoted strings are matched as a unit.
  const re = /<a\b((?:[^>"']|"[^"]*"|'[^']*')*)>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(html))) {
    const tag = m[1];
    const href = attr(tag, "href");
    if (!/^https?:\/\//i.test(href)) continue;
    if (!allowPlacements && PLACEMENT.test(href + " " + tag)) continue;
    const url = cleanUrl(href);
    const host = url && hostOf(url);
    if (!host) continue;
    const isOwn = host === own || host.endsWith("." + ownRoot) || host === ownRoot;
    // Some newsletters route every story through a redirect on their own host.
    if (isOwn ? !(ownLinks && ownLinks.test(url)) : NOT_A_SITE.test(host)) continue;
    const img = m[2].match(/<img\b[^>]*>/i);
    let label = stripTags(m[2]) || attr(tag, "aria-label") || attr(tag, "title") || (img ? attr(img[0], "alt") : "");
    label = label.replace(/^(visit|launch|view|open|go to)\s+(the\s+)?(web)?site\s*:?\s*/i, "").replace(/\s+website$/i, "").trim();
    label = label.replace(/^\W+/, "").replace(/^open\s+(.+?)\s+(in a new tab|externally)$/i, "$1").replace(/^(visit|launch|view|open)\s+/i, "").trim();
    if (label.length < 3 || /^(demo|live demo|website|site|here)$/i.test(label)) label = "";
    if (/^(read|view) (on|in) (the )?(web|browser)$/i.test(label)) continue;
    // "Visit", an arrow or a bare URL says nothing. The site's own address is a better name.
    if (/^(visit|view|open|launch|link|website|site|live|go|see more|read more|more)?\W*$/i.test(label) || /^https?:\/\//i.test(label)) label = "";
    const via = isOwn ? attr(tag, "title") : "";
    found.push({ url, host, label: clip(label, 110), via });
  }
  return found;
}

function parseFeed(xml) {
  const items = [];
  const re = /<(item|entry)\b[^>]*>([\s\S]*?)<\/\1>/gi;
  let m;
  while ((m = re.exec(xml))) {
    const body = m[2];
    const tagText = (names) => {
      for (const n of names) {
        const t = body.match(new RegExp(`<${n}\\b[^>]*>([\\s\\S]*?)<\\/${n}>`, "i"));
        if (t) return t[1];
      }
      return "";
    };
    let link = stripTags(tagText(["link"]));
    if (!/^https?:/.test(link)) {
      const links = [...body.matchAll(/<link\b[^>]*>/gi)].map((l) => l[0]);
      const best = links.find((l) => /rel=["']alternate["']/i.test(l)) || links.find((l) => !/rel=/i.test(l)) || links[0];
      link = best ? attr(best, "href") : "";
    }
    const dateText = stripTags(tagText(["pubDate", "published", "updated", "dc:date"]));
    const date = dateText ? new Date(dateText) : null;
    const rawContent = tagText(["content:encoded", "content", "description", "summary"]);
    const cats = [...body.matchAll(/<category\b([^>]*)>([\s\S]*?)<\/category>|<category\b([^>]*)\/>/gi)]
      .map((c) => stripTags(c[2] || "") || attr(c[1] || c[3] || "", "term"))
      .filter(Boolean);
    items.push({
      title: stripTags(tagText(["title"])),
      url: cleanUrl(link) || link,
      date: date && !Number.isNaN(+date) ? date : null,
      summary: clip(stripTags(rawContent), 260),
      html: decodeEntities(rawContent.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")),
      tags: [...new Set(cats)].slice(0, 6),
    });
  }
  return items;
}

const within = (date, d) => !date || now - +date <= d * 86400000;
const iso = (d) => (d ? d.toISOString().slice(0, 10) : "");

const handlers = {
  async links(src) {
    const html = await get(src.url);
    const seen = new Set();
    const sites = [];
    for (const l of outboundLinks(html, src.url)) {
      const key = siteKey(l.url);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      sites.push({ url: l.url, key, name: l.label });
      if (sites.length >= (src.max || 24)) break;
    }
    return { sites };
  },

  async feed(src) {
    const all = parseFeed(await get(src.url));
    let items = all.filter((i) => within(i.date, src.days || days)).slice(0, src.max || 12);
    // A quiet feed still has a latest word. Show it with its date and let the reader judge its age.
    if (!items.length) items = all.slice(0, 3);
    if (src.lens === "design") {
      // A gallery feed points at the gallery's own detail pages. The name is still a signal.
      return { names: items.map((i) => ({ name: i.title, detail: i.url, tags: i.tags, date: iso(i.date) })) };
    }
    return { items: items.map((i) => ({ title: i.title, url: i.url, date: iso(i.date), summary: i.summary, tags: i.tags })) };
  },

  async newsletter(src) {
    const issues = parseFeed(await get(src.url)).slice(0, src.issues || 2);
    const seen = new Set();
    const items = [];
    for (const issue of issues) {
      for (const l of outboundLinks(issue.html, src.url, { ownLinks: /\/link\/\d+/ })) {
        // Short anchors in a newsletter are asides ("demo here", "via someone"), not stories.
        if (seen.has(l.url) || l.label.length < 25 || /free trial|claim your|sponsor|sign up|subscribe|register now/i.test(l.label)) continue;
        seen.add(l.url);
        items.push({ title: l.label, url: l.url, date: iso(issue.date), summary: l.via ? `on ${l.via}` : "", tags: [] });
      }
    }
    return { items: items.slice(0, src.max || 40) };
  },

  async hn(src) {
    const since = Math.floor((now - (src.days || days) * 86400000) / 1000);
    const data = JSON.parse(await get(src.url.replace("{since}", since)));
    const items = (data.hits || [])
      .sort((a, b) => b.points - a.points)
      .map((h) => ({
        title: h.title,
        url: cleanUrl(h.url || "") || `https://news.ycombinator.com/item?id=${h.objectID}`,
        date: (h.created_at || "").slice(0, 10),
        summary: `${h.points} points, ${h.num_comments} comments. Discussion: https://news.ycombinator.com/item?id=${h.objectID}`,
        tags: [],
      }));
    return { items };
  },

  async "github-trending"(src) {
    const html = await get(src.url);
    const items = [];
    for (const row of html.split(/<article\b[^>]*class="[^"]*Box-row/).slice(1)) {
      const repo = row.match(/<h2\b[\s\S]*?href="\/([^"/]+\/[^"/]+)"/);
      if (!repo) continue;
      const desc = row.match(/<p\b[^>]*class="[^"]*col-9[^"]*"[^>]*>([\s\S]*?)<\/p>/);
      const stars = row.match(/([\d,]+)\s+stars this week/);
      if (!stars || Number(stars[1].replace(/,/g, "")) < (src.minStars || 300)) continue;
      items.push({
        title: repo[1],
        url: `https://github.com/${repo[1]}`,
        date: "",
        summary: [desc ? clip(stripTags(desc[1]), 200) : "", stars ? `${stars[1]} stars this week` : ""].filter(Boolean).join(" · "),
        tags: [],
      });
    }
    return { items: items.slice(0, src.max || 12) };
  },
};

const topicWords = topic.split(/[^a-z0-9]+/).filter(Boolean);
const matchesTopic = (list = []) => topicWords.length > 0 && list.some((t) => topicWords.some((w) => t.includes(w) || w.includes(t)));

const active = config.sources.filter((s) => {
  if (lens !== "all" && s.lens !== lens) return false;
  if (s.onlyTopic) return matchesTopic(s.onlyTopic);
  return true;
});

const results = await Promise.all(
  active.map(async (src) => {
    try {
      if (!handlers[src.kind]) throw new Error(`unknown kind "${src.kind}"`);
      return { src, ...(await handlers[src.kind](src)) };
    } catch (e) {
      return { src, error: e.name === "TimeoutError" ? "timed out" : e.message };
    }
  }),
);

// Design: merge by site, so a site several galleries picked independently rises to the top.
const sites = new Map();
const names = [];
for (const r of results) {
  for (const s of r.sites || []) {
    const cur = sites.get(s.key) || { key: s.key, url: s.url, name: "", sources: [], onTopic: false };
    if (!cur.name && s.name) cur.name = s.name;
    cur.sources.push(r.src.name);
    cur.onTopic ||= matchesTopic([...(r.src.topics || []), ...(r.src.onlyTopic || [])]);
    sites.set(s.key, cur);
  }
  for (const n of r.names || []) names.push({ ...n, source: r.src.name });
}
let design = [...sites.values()];
const seenSites = design.filter((s) => history.sites[s.key]);
if (!includeSeen) design = design.filter((s) => !history.sites[s.key]);
design.sort((a, b) => b.sources.length - a.sources.length || Number(b.onTopic) - Number(a.onTopic));

// Tech: keep source order, drop links a previous gallery already cited.
const citedBefore = new Set(Object.values(history.tech).flatMap((t) => t.urls || []));
const tech = [];
let seenTech = 0;
for (const r of results) {
  if (!r.items) continue;
  const fresh = r.items.filter((i) => includeSeen || !citedBefore.has(i.url));
  seenTech += r.items.length - fresh.length;
  if (fresh.length) tech.push({ source: r.src.name, items: fresh });
}

// The same story from several sources is the tech equivalent of a site two galleries picked.
const norm = (t) => t.toLowerCase().replace(/^show hn:\s*/, "").replace(/[^a-z0-9]+/g, " ").trim();
const mentions = new Map();
for (const t of tech) for (const i of t.items) {
  for (const k of new Set([i.url, norm(i.title).length > 14 ? "t:" + norm(i.title) : null].filter(Boolean))) {
    const m = mentions.get(k) || { title: i.title, url: i.url, sources: new Set() };
    m.sources.add(t.source);
    mentions.set(k, m);
  }
}
const multiTech = [...new Map([...mentions.values()].filter((m) => m.sources.size > 1).map((m) => [m.url, m])).values()];

const errors = results.filter((r) => r.error).map((r) => ({ source: r.src.name, url: r.src.url, error: r.error }));
const empty = results.filter((r) => !r.error && !(r.sites?.length || r.items?.length || r.names?.length)).map((r) => r.src.name);

mkdirSync(out, { recursive: true });
writeFileSync(
  join(out, "candidates.json"),
  JSON.stringify({ generated: new Date().toISOString(), topic, days, design, names, tech, errors, empty }, null, 2),
);

const L = [];
L.push(`# Web trends candidates, ${new Date().toISOString().slice(0, 10)}`);
L.push("");
L.push(`Topic: ${topic || "none"} · tech window: ${days} days · sources read: ${results.length - errors.length} of ${results.length}`);
L.push("Some feeds use a longer window, set per source, and a feed with nothing recent shows its latest three items. Every item carries its date, so judge freshness from that.");
if (!includeSeen) L.push(`Left out because an earlier gallery showed them: ${seenSites.length} sites, ${seenTech} tech links.`);
L.push("");
if (lens !== "tech") {
  const multi = design.filter((s) => s.sources.length > 1);
  L.push(`## Design: ${design.length} candidate sites`);
  L.push("");
  if (multi.length) {
    L.push("### Picked by more than one gallery");
    for (const s of multi) L.push(`- ${s.name || s.key} · ${s.url} · ${s.sources.join(", ")}`);
    L.push("");
  }
  for (const r of results) {
    if (!r.sites) continue;
    const rows = r.sites.filter((s) => sites.get(s.key)?.sources.length === 1 && (includeSeen || !history.sites[s.key]));
    if (!rows.length) continue;
    const mark = matchesTopic([...(r.src.topics || []), ...(r.src.onlyTopic || [])]) ? " (matches the topic)" : "";
    L.push(`### ${r.src.name}${mark}`);
    for (const s of rows) L.push(`- ${s.name || s.key} · ${s.url}`);
    L.push("");
  }
  if (names.length) {
    L.push("### Names only (the gallery links to its own detail page, so find the site's URL before picking one)");
    for (const n of names) L.push(`- ${n.name} · ${n.source}${n.tags.length ? " · " + n.tags.join(", ") : ""} · ${n.detail}`);
    L.push("");
  }
}
if (lens !== "design") {
  L.push(`## Tech: ${tech.reduce((n, t) => n + t.items.length, 0)} candidate items`);
  L.push("");
  if (multiTech.length) {
    L.push("### Mentioned by more than one source");
    for (const m of multiTech) L.push(`- ${m.title} · ${m.url} · ${[...m.sources].join(", ")}`);
    L.push("");
  }
  for (const t of tech) {
    L.push(`### ${t.source}`);
    for (const i of t.items) L.push(`- ${i.date ? i.date + " · " : ""}${i.title} · ${i.url}${i.summary ? "\n  " + i.summary : ""}`);
    L.push("");
  }
  const covered = Object.entries(history.tech);
  if (covered.length) {
    L.push("### Tech already covered in earlier galleries (skip unless something new happened)");
    L.push(covered.map(([name, t]) => `${name} (${t.shown})`).join(" · "));
    L.push("");
  }
}
if (errors.length || empty.length) {
  L.push("## Sources that gave nothing");
  for (const e of errors) L.push(`- ${e.source}: ${e.error} (${e.url})`);
  for (const e of empty) L.push(`- ${e}: read, but no items in the window`);
  L.push("");
}
writeFileSync(join(out, "digest.md"), L.join("\n"));

console.log(`design: ${design.length} sites (${design.filter((s) => s.sources.length > 1).length} in 2+ galleries), ${names.length} names only`);
console.log(`tech: ${tech.reduce((n, t) => n + t.items.length, 0)} items from ${tech.length} sources`);
if (!includeSeen) console.log(`already shown and left out: ${seenSites.length} sites, ${seenTech} tech links`);
for (const e of errors) console.log(`skipped ${e.source}: ${e.error}`);
if (empty.length) console.log(`nothing in window: ${empty.join(", ")}`);
console.log(`digest: ${join(out, "digest.md")}`);
