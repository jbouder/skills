#!/usr/bin/env node
// Checks picks.json, merges it with shots.json, writes the gallery, and records what was
// shown so the next run skips it.
//
//   node build-gallery.mjs --run <run dir> [--out <gallery dir>] [--inline] [--check] [--no-history]
//
// <run dir> holds picks.json (written by Claude), shots.json and shots/ (from shoot.mjs)
// and candidates.json (from gather.mjs). The gallery goes to ~/web-trends/<date>[-<topic>]/
// unless --out names another folder. --inline embeds the screenshots, giving one file that
// can be sent to someone. --check validates and stops. Nothing is written when a check fails.

import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { hostOf, loadHistory, parseArgs, saveHistory, siteKey, slugify } from "./lib.mjs";

const { one, has } = parseArgs(process.argv.slice(2));
if (has("--help") || !one("--run")) {
  console.log("usage: build-gallery.mjs --run <run dir> [--out <gallery dir>] [--inline] [--check] [--no-history]");
  process.exit(has("--help") ? 0 : 1);
}

const here = dirname(fileURLToPath(import.meta.url));
const run = resolve(one("--run"));
const readJson = (name, fallback) => {
  const p = join(run, name);
  if (!existsSync(p)) return fallback;
  try { return JSON.parse(readFileSync(p, "utf8")); } catch (e) { console.error(`${name} is not valid JSON: ${e.message}`); process.exit(1); }
};
const picks = readJson("picks.json");
if (!picks) { console.error(`No picks.json in ${run}. Write it first (see references/picks.md).`); process.exit(1); }
const shots = readJson("shots.json", []);
const candidates = readJson("candidates.json", { design: [], names: [], tech: [], errors: [] });

const errors = [];
const warnings = [];
const text = (v) => typeof v === "string" && v.trim().length > 0;
const KINDS = ["css", "html", "javascript", "browser api", "browser release", "library", "framework", "tool", "technique", "standard"];
const READINESS = ["ready", "partial", "early"];
const DASH = new RegExp(String.fromCharCode(8212));

if (!text(picks.headline)) errors.push("headline is missing");
else if (picks.headline.split(/\s+/).length > 10) warnings.push("headline is over 10 words. It is set very large, so shorter reads better.");
if (!text(picks.summary)) errors.push("summary is missing");
if (!Array.isArray(picks.sites) || !picks.sites.length) errors.push("sites is empty");
picks.sites ||= [];
picks.trends ||= [];
picks.tech ||= [];

const shotByKey = new Map(shots.map((s) => [s.key, s]));
const candByKey = new Map((candidates.design || []).map((c) => [c.key, c]));
const idByKey = new Map();
const sites = [];
for (const [i, s] of picks.sites.entries()) {
  const at = `sites[${i}]${s.name ? ` (${s.name})` : ""}`;
  const key = s.url && siteKey(s.url);
  if (!key) { errors.push(`${at}: url is missing or not a URL`); continue; }
  if (idByKey.has(key)) { errors.push(`${at}: the same site is listed twice`); continue; }
  for (const f of ["name", "why", "steal", "built"]) if (!text(s[f])) errors.push(`${at}: ${f} is missing`);
  if (!Array.isArray(s.tags) || s.tags.length < 1 || s.tags.length > 5) errors.push(`${at}: give 1 to 5 tags`);
  const shot = shotByKey.get(key);
  if (!shot) { errors.push(`${at}: no entry in shots.json. Run shoot.mjs on ${s.url}`); continue; }
  if (!shot.ok) { errors.push(`${at}: the capture failed (${shot.error}). Drop the site or capture it again.`); continue; }
  if (!shot.shots?.hero || !existsSync(join(run, shot.shots.hero))) { errors.push(`${at}: screenshot file is missing`); continue; }
  const detected = new Set([...shot.stack.frameworks, ...shot.stack.builders, ...shot.stack.libraries, ...shot.stack.css, ...shot.stack.platform, ...shot.stack.hosting]);
  if (!shot.shots.mobile) warnings.push(`${at}: no phone screenshot. The gallery will show the desktop shots only.`);
  for (const n of shot.notes || []) if (/nearly empty/.test(n)) warnings.push(`${at}: ${n}.`);
  const highlights = s.highlights || [];
  if (!highlights.length) warnings.push(`${at}: no highlights. Name the 2 to 4 pieces of tech that carry the site.`);
  for (const h of highlights) if (!detected.has(h)) warnings.push(`${at}: highlight "${h}" was not detected on the site. Keep it only if you confirmed it another way, and say how in "built".`);
  const id = "s-" + slugify(key);
  idByKey.set(key, id);
  sites.push({
    id, url: s.url, name: s.name, by: s.by || "", why: s.why, steal: s.steal, built: s.built,
    tags: (s.tags || []).map((t) => String(t).toLowerCase().trim()),
    highlights,
    sources: s.sources?.length ? s.sources : candByKey.get(key)?.sources || [],
    shots: shot.shots, stack: shot.stack, fonts: shot.fonts, palette: shot.palette, signals: shot.signals,
  });
}

const refToId = (ref, at) => {
  const id = idByKey.get(siteKey(ref) || "") || [...idByKey.entries()].find(([k]) => k === ref || hostOf("https://" + k) === ref)?.[1];
  if (!id) errors.push(`${at}: "${ref}" is not one of the picked sites. Use the site's url.`);
  return id;
};

const trends = picks.trends.map((t, i) => {
  const at = `trends[${i}]${t.name ? ` (${t.name})` : ""}`;
  for (const f of ["name", "what"]) if (!text(t[f])) errors.push(`${at}: ${f} is missing`);
  const ids = (t.sites || []).map((r) => refToId(r, at)).filter(Boolean);
  if (ids.length < 2) warnings.push(`${at}: a trend needs at least 2 sites showing it. With one, it is a note about that site.`);
  return { name: t.name, what: t.what, try: t.try || "", sites: ids };
});

const tech = picks.tech.map((t, i) => {
  const at = `tech[${i}]${t.name ? ` (${t.name})` : ""}`;
  for (const f of ["name", "what", "why", "status", "url"]) if (!text(t[f])) errors.push(`${at}: ${f} is missing`);
  if (t.url && !/^https?:\/\//.test(t.url)) errors.push(`${at}: url must start with http`);
  if (!KINDS.includes(t.kind)) errors.push(`${at}: kind must be one of ${KINDS.join(", ")}`);
  if (!READINESS.includes(t.readiness)) errors.push(`${at}: readiness must be ready, partial or early`);
  return {
    name: t.name, kind: t.kind, status: t.status, readiness: t.readiness, what: t.what, why: t.why,
    try: t.try || "", code: t.code || "", url: t.url, date: t.date || "",
    links: (t.links || []).filter((l) => text(l?.label) && /^https?:\/\//.test(l?.url || "")),
    seenOn: (t.seenOn || []).map((r) => refToId(r, at)).filter(Boolean),
  };
});

const prose = JSON.stringify({ h: picks.headline, s: picks.summary, sites: picks.sites.map((s) => [s.why, s.steal, s.built]), trends: picks.trends, tech: picks.tech.map((t) => [t.what, t.why, t.try, t.status]) });
if (DASH.test(prose)) errors.push("the text contains an em dash. Use a period or a comma.");
if (sites.length && sites.length < 6) warnings.push(`only ${sites.length} sites. Aim for 8 to 12 unless the topic is narrow.`);
if (tech.length < 4) warnings.push(`only ${tech.length} tech picks. Aim for 5 to 8.`);
if (!trends.length) warnings.push("no trends. The summary across the picks is half the point of a run.");

for (const w of warnings) console.log(`warning: ${w}`);
if (errors.length) {
  for (const e of errors) console.error(`error: ${e}`);
  console.error(`\n${errors.length} problem${errors.length > 1 ? "s" : ""} in picks.json. Nothing was written.`);
  process.exit(1);
}
if (has("--check")) { console.log(`picks.json is valid: ${sites.length} sites, ${trends.length} trends, ${tech.length} tech.`); process.exit(0); }

const now = new Date();
const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
const dateLong = now.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
const topic = (picks.topic || candidates.topic || "").trim();
const out = resolve(one("--out", join(homedir(), "web-trends", date + (topic ? "-" + slugify(topic) : ""))));
mkdirSync(join(out, "shots"), { recursive: true });

const inline = has("--inline");
for (const s of sites) {
  for (const [k, rel] of Object.entries(s.shots)) {
    const src = join(run, rel);
    if (!existsSync(src)) { delete s.shots[k]; continue; }
    if (inline) s.shots[k] = "data:image/jpeg;base64," + readFileSync(src).toString("base64");
    else copyFileSync(src, join(out, rel));
  }
}

const history = loadHistory();
const data = {
  headline: picks.headline, summary: picks.summary, topic, date, dateLong, trends, sites, tech,
  stats: {
    sitesConsidered: (candidates.design || []).length + (candidates.names || []).length || sites.length,
    techConsidered: (candidates.tech || []).reduce((n, t) => n + t.items.length, 0) || tech.length,
    sourcesRead: new Set([...(candidates.design || []).flatMap((d) => d.sources), ...(candidates.tech || []).map((t) => t.source)]).size,
    sourcesFailed: (candidates.errors || []).map((e) => e.source),
    sitesSeenBefore: Object.keys(history.sites).length,
  },
};

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const template = readFileSync(join(here, "..", "assets", "gallery-template.html"), "utf8");
const html = template
  .replace("__TITLE__", () => esc(`Web trends, ${dateLong}${topic ? ": " + topic : ""}`))
  .replace("__DATA__", () => JSON.stringify(data).replace(/</g, "\\u003c"));
writeFileSync(join(out, "index.html"), html);
writeFileSync(join(out, "picks.json"), JSON.stringify(picks, null, 2) + "\n");

if (!has("--no-history") && !history.unreadable) {
  for (const s of sites) history.sites[siteKey(s.url)] ||= { name: s.name, url: s.url, shown: date };
  for (const t of tech) history.tech[t.name] ||= { shown: date, urls: [t.url, ...t.links.map((l) => l.url)] };
  history.runs.push({ date, topic, gallery: join(out, "index.html"), sites: sites.length, tech: tech.length });
  saveHistory(history);
}

console.log(`gallery: ${join(out, "index.html")}`);
console.log(`${sites.length} sites, ${trends.length} trends, ${tech.length} tech picks${inline ? ", screenshots embedded" : ""}`);
if (has("--no-history")) console.log("history not updated (--no-history)");
