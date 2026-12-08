// Shared helpers for the web-trends scripts: the history file, URL keys, text cleanup.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

// The history lives outside the skill folder so reinstalling the skill does not reset it.
export const historyPath = () =>
  process.env.WEB_TRENDS_HISTORY || join(homedir(), ".claude", "web-trends", "seen.json");

export function loadHistory() {
  const p = historyPath();
  if (!existsSync(p)) return { sites: {}, tech: {}, runs: [] };
  try {
    const h = JSON.parse(readFileSync(p, "utf8"));
    return { sites: h.sites || {}, tech: h.tech || {}, runs: h.runs || [] };
  } catch {
    console.error(`History file ${p} is not valid JSON. Ignoring it for this run and leaving it untouched.`);
    return { sites: {}, tech: {}, runs: [], unreadable: true };
  }
}

export function saveHistory(history) {
  const p = historyPath();
  mkdirSync(dirname(p), { recursive: true });
  const { unreadable, ...rest } = history;
  writeFileSync(p, JSON.stringify(rest, null, 2) + "\n");
}

const TRACKING = /^(utm_.*|ref|via|source|src|fbclid|gclid|mc_cid|mc_eid|ref_src|referrer)$/i;

// Drops tracking parameters and the hash, so the same site from two galleries compares equal.
export function cleanUrl(raw) {
  try {
    const u = new URL(decodeEntities(raw).trim());
    if (!/^https?:$/.test(u.protocol)) return null;
    for (const k of [...u.searchParams.keys()]) if (TRACKING.test(k)) u.searchParams.delete(k);
    u.hash = "";
    return u.toString();
  } catch {
    return null;
  }
}

// One key per site: the host without www, plus the path when the path is the site
// (expedia.com/route66), but not when it is only a locale (/en, /en-us).
export function siteKey(raw) {
  try {
    const u = new URL(raw);
    const host = u.hostname.toLowerCase().replace(/^www\./, "");
    const path = u.pathname.replace(/\/+$/, "");
    if (!path || /^\/[a-z]{2}([-_][a-z]{2})?$/i.test(path) || /^\/(home|index(\.html?)?)$/i.test(path)) return host;
    return host + path.toLowerCase();
  } catch {
    return null;
  }
}

export const hostOf = (raw) => {
  try { return new URL(raw).hostname.toLowerCase().replace(/^www\./, ""); } catch { return null; }
};

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "-", mdash: "-", hellip: "...", rsquo: "'", lsquo: "'", rdquo: '"', ldquo: '"' };

export function decodeEntities(s = "") {
  return String(s)
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m);
}

export function stripTags(html = "") {
  return decodeEntities(
    String(html)
      .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
      .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, " ")
      .replace(/<[^>]+>/g, " "),
  ).replace(/\s+/g, " ").trim();
}

export const clip = (s, n) => (s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s);

export const slugify = (s) =>
  String(s).toLowerCase().replace(/^https?:\/\//, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "site";

export function parseArgs(argv) {
  const one = (name, fallback) => { const i = argv.indexOf(name); return i >= 0 && argv[i + 1] !== undefined ? argv[i + 1] : fallback; };
  const has = (name) => argv.includes(name);
  return { one, has };
}

// The scripts say who they are. A site that refuses an honest client is skipped, not worked around.
export const USER_AGENT = "web-trends-skill/1.0 (design and web platform research; one request per source per run)";
