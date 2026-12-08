#!/usr/bin/env node
// Visits each shortlisted site in a real browser, takes screenshots, and reads how the
// site is built: framework, site builder, motion and 3D libraries, modern CSS and
// platform features found in its code, loaded fonts, a color palette and layout signals.
//
//   node shoot.mjs --out <run dir> <url> [<url> ...]
//   node shoot.mjs --out <run dir> --from <file with one URL per line>
//        [--concurrency 4] [--settle-ms 5000] [--no-mobile] [--timeout-ms 30000]
//
// Writes JPEGs to <out>/shots/ and one entry per site to <out>/shots.json. Running it
// again adds to shots.json and replaces entries for the same URL.

import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { cleanUrl, parseArgs, siteKey, slugify } from "./lib.mjs";

const argv = process.argv.slice(2);
const { one, has } = parseArgs(argv);
const flagsWithValue = new Set(["--out", "--from", "--concurrency", "--settle-ms", "--timeout-ms"]);
let urls = argv.filter((a, i) => /^https?:\/\//.test(a) && !flagsWithValue.has(argv[i - 1]));
if (one("--from")) urls.push(...readFileSync(resolve(one("--from")), "utf8").split(/\s+/).filter((l) => /^https?:\/\//.test(l)));
urls = [...new Set(urls.map(cleanUrl).filter(Boolean))];

if (has("--help") || !one("--out") || !urls.length) {
  console.log("usage: shoot.mjs --out <run dir> <url> [<url> ...] | --from <file> [--concurrency 4] [--settle-ms 3500] [--no-mobile] [--timeout-ms 30000]");
  process.exit(has("--help") ? 0 : 1);
}

let chromium;
try {
  ({ chromium } = await import("playwright"));
} catch {
  console.error("Playwright is not installed for this skill. Run:\n  npm ci --prefix <skill-dir> --no-audit --no-fund && (cd <skill-dir> && npx playwright install chromium)");
  process.exit(2);
}

const out = resolve(one("--out"));
mkdirSync(join(out, "shots"), { recursive: true });
const concurrency = Math.max(1, Number(one("--concurrency", 4)));
const settleMs = Number(one("--settle-ms", 5000));
const timeoutMs = Number(one("--timeout-ms", 30000));
const mobile = !has("--no-mobile");

// What to look for in the CSS and JavaScript a site ships. Each is [label, pattern].
const CSS_FEATURES = [
  ["scroll-driven animations", /animation-timeline\s*:|scroll-timeline|view-timeline/i],
  ["view transitions", /@view-transition|view-transition-name\s*:|::view-transition/i],
  ["anchor positioning", /anchor-name\s*:|position-anchor\s*:|position-area\s*:|@position-try/i],
  ["container queries", /@container\b/i],
  ["container query units", /\d(cqw|cqh|cqi|cqb|cqmin|cqmax)\b/i],
  [":has()", /:has\(/i],
  ["CSS nesting", /[{;]\s*&[\s:.>+~\[]/],
  ["cascade layers", /@layer\b/i],
  ["@scope", /@scope\b/i],
  ["@starting-style", /@starting-style\b/i],
  ["@property", /@property\s+--/i],
  ["subgrid", /\bsubgrid\b/i],
  ["oklch / oklab color", /\bokl(ch|ab)\(/i],
  ["color-mix()", /color-mix\(/i],
  ["relative color syntax", /\b(rgb|hsl|oklch|oklab|lch|lab|color)\(\s*from\s/i],
  ["light-dark()", /light-dark\(/i],
  ["display-p3 color", /color\(\s*display-p3/i],
  ["text-wrap balance / pretty", /text-wrap(-style)?\s*:\s*(balance|pretty)/i],
  ["fluid type with clamp()", /font-size\s*:\s*clamp\(/i],
  ["variable fonts", /font-variation-settings\s*:|font-weight\s*:\s*\d{2,3}\s+\d{3}/i],
  ["dynamic viewport units", /\d(dvh|svh|lvh|dvw)\b/i],
  ["scroll snap", /scroll-snap-type\s*:/i],
  ["scroll-state queries", /scroll-state\(/i],
  ["backdrop-filter", /backdrop-filter\s*:/i],
  ["mix-blend-mode", /mix-blend-mode\s*:/i],
  ["masks", /mask-image\s*:|mask\s*:\s*(url|linear-gradient|radial-gradient)/i],
  ["clip-path", /clip-path\s*:\s*(polygon|path|inset|circle|ellipse|shape)/i],
  ["corner-shape", /corner-shape\s*:/i],
  ["interpolate-size / calc-size()", /interpolate-size\s*:|calc-size\(/i],
  ["field-sizing", /field-sizing\s*:/i],
  ["CSS if()", /:\s*if\(\s*(style|media|supports)\(/i],
  ["sibling-index()", /sibling-(index|count)\(/i],
  ["custom functions (@function)", /@function\s+--/i],
  ["trig and math functions", /\b(sin|cos|tan|atan2|pow|sqrt|round|mod|rem)\(/i],
  ["linear() easing", /:\s*[^;{}]*\blinear\(\s*0/i],
  ["popover / top layer styles", /:popover-open|::backdrop|overlay\s*:/i],
  ["3D transforms", /perspective\s*:|transform-style\s*:\s*preserve-3d|rotate3d\(|translateZ\(/i],
  ["sticky positioning", /position\s*:\s*sticky/i],
  ["CSS grid", /display\s*:\s*(inline-)?grid/i],
];

const JS_FEATURES = [
  ["View Transitions API", /startViewTransition/],
  ["WebGPU", /navigator\.gpu\b|requestAdapter\(/],
  ["Web Animations API", /\.animate\(\s*[\[{]/],
  ["ScrollTimeline / ViewTimeline in JS", /new (Scroll|View)Timeline\(/],
  ["Web Audio", /AudioContext\(/],
  ["Navigation API", /navigation\.addEventListener\(\s*["']navigate/],
  ["OffscreenCanvas", /OffscreenCanvas/],
  ["Web Workers", /new Worker\(/],
  ["WebAssembly", /WebAssembly\.(instantiate|compile)/],
  ["Speculation Rules (injected)", /speculationrules/],
  ["scheduler.yield / postTask", /scheduler\.(yield|postTask)\(/],
  ["Pointer lock / device orientation", /requestPointerLock|deviceorientation/],
];

// Libraries are found by what they leave behind: file names, globals, bundled strings, DOM marks.
const LIBS = [
  { name: "GSAP", url: /gsap|greensock|TweenMax/i, js: /_gsap\b|gsap\.registerPlugin|GreenSock/ },
  { name: "GSAP ScrollTrigger", url: /ScrollTrigger/i, js: /ScrollTrigger\.(create|refresh|batch)|scrollTrigger\s*:/ },
  { name: "GSAP SplitText", url: /SplitText/i, js: /SplitText\.create|new SplitText\(/ },
  { name: "Lenis", url: /lenis/i, js: /lenis-smooth|lenis-stopped|data-lenis-prevent/ },
  { name: "Locomotive Scroll", url: /locomotive-scroll/i, js: /data-scroll-container|has-scroll-smooth/ },
  { name: "Three.js", url: /three(\.module|\.min|@|\/build)/i, js: /THREE\.WebGLRenderer|WebGLRenderer\b[\s\S]{0,40}antialias|__THREE__/ },
  { name: "React Three Fiber", js: /@react-three\/fiber|__r3f/ },
  { name: "OGL", url: /\bogl\b/i, js: /OGLRenderingContext/ },
  { name: "PixiJS", url: /pixi(\.min)?\.js|pixi\.js@/i, js: /PIXI\.Application|__PIXI_APP__|pixi\.js/ },
  { name: "Babylon.js", url: /babylon/i, js: /BABYLON\.Engine/ },
  { name: "Spline", url: /spline(code|\.design)|splinetool/i, js: /@splinetool|spline-viewer/ },
  { name: "Rive", url: /rive(-app|\.app|\.wasm)|@rive-app/i, js: /@rive-app|\.riv\b/ },
  { name: "Lottie", url: /lottie|bodymovin/i, js: /bodymovin|lottie-web|dotlottie/ },
  { name: "Unicorn Studio", url: /unicorn\.studio|unicornstudio/i, js: /UnicornStudio/ },
  { name: "Motion (Framer Motion)", url: /framer-motion|motion@|\/motion\./i, js: /framer-motion|data-framer-appear-id|MotionConfig|motion-dom/ },
  { name: "anime.js", url: /anime(\.min|\.es|js)/i, js: /animejs/ },
  { name: "Theatre.js", url: /theatre/i, js: /@theatre\/core/ },
  { name: "Barba.js", url: /barba/i, js: /data-barba|@barba\/core/ },
  { name: "Swup", url: /swup/i, js: /swup:|data-swup/ },
  { name: "Taxi.js", url: /taxi/i, js: /data-taxi/ },
  { name: "Swiper", url: /swiper/i, js: /swiper-wrapper/ },
  { name: "Embla Carousel", url: /embla/i, js: /embla__|emblaApi|EmblaCarousel/ },
  { name: "Matter.js", url: /matter(\.min)?\.js/i, js: /Matter\.Engine/ },
  { name: "Rapier physics", url: /rapier/i, js: /@dimforge\/rapier/ },
  { name: "p5.js", url: /p5(\.min)?\.js/i, js: /p5\.prototype/ },
  { name: "D3", url: /d3(\.v\d|\.min|@)/i, js: /d3-selection|d3\.select\(/ },
  { name: "Tone.js / Howler", url: /\btone(\.min)?\.js|howler/i, js: /HowlerGlobal|Tone\.Transport/ },
  { name: "Alpine.js", url: /alpine/i, js: /Alpine\.start|x-data/ },
  { name: "htmx", url: /htmx/i, js: /htmx\.org|hx-get/ },
  { name: "Tailwind CSS", css: /--tw-[a-z-]+\s*:/ },
  { name: "Sanity", url: /cdn\.sanity\.io/i },
  { name: "Contentful", url: /ctfassets\.net/i },
  { name: "Storyblok", url: /storyblok\.com/i },
  { name: "Prismic", url: /prismic\.io/i },
  { name: "DatoCMS", url: /datocms-assets/i },
  { name: "Mux video", url: /mux\.com/i },
];

const COOKIE_WORDS = /^\s*(accept( all)?( cookies)?|allow( all)?( cookies)?|agree|i agree|got it|ok(ay)?|accept & close|alle akzeptieren|akzeptieren|tout accepter|accepter|aceptar( todo)?|accetta( tutto)?|continue|close)\s*$/i;

// Runs in the page. Returns what only the live DOM can say.
function inspect() {
  const q = (s) => document.querySelector(s);
  const qa = (s) => [...document.querySelectorAll(s)];
  const meta = (n) => q(`meta[name="${n}"], meta[property="${n}"]`)?.content || "";
  const scripts = qa("script[src]").map((s) => s.src);
  const anySrc = (re) => scripts.some((s) => re.test(s));
  const generator = meta("generator");

  const frameworks = [];
  const add = (cond, name) => { if (cond && !frameworks.includes(name)) frameworks.push(name); };
  add(q("#__next") || window.__NEXT_DATA__ || window.next || anySrc(/\/_next\//), "Next.js");
  add(q("#__nuxt") || window.__NUXT__ || anySrc(/\/_nuxt\//), "Nuxt");
  add(q("astro-island") || /astro/i.test(generator) || q("[data-astro-cid]") || qa("[class*='astro-']").length > 0, "Astro");
  add(q("[data-sveltekit-preload-data]") || anySrc(/\/_app\/immutable\//) || q("[class*='svelte-']"), "SvelteKit / Svelte");
  add(window.__remixContext || window.__reactRouterContext, "React Router / Remix");
  add(q("#___gatsby"), "Gatsby");
  add(q("[ng-version]"), "Angular");
  add(q("[q\\:container]"), "Qwik");
  add(window.__VUE__ || q("[data-v-app]") || q("#app")?.__vue_app__, "Vue");
  add(window.$tsr || window.__TSR_SSR__ || window.__TSR__, "TanStack Start");
  const reactRoot = qa("body, body > *, body > * > *").some((el) => Object.keys(el).some((k) => k.startsWith("__reactContainer") || k.startsWith("__reactFiber")));
  add(reactRoot || q("[data-reactroot]"), "React");
  add(q("[data-turbo], turbo-frame") || window.Turbo, "Hotwire Turbo");
  add(window.Livewire || q("[wire\\:id]"), "Livewire");
  add(/hugo/i.test(generator), "Hugo");
  add(/eleventy/i.test(generator), "Eleventy");
  add(/jekyll/i.test(generator), "Jekyll");

  const builders = [];
  const addB = (cond, name) => { if (cond && !builders.includes(name)) builders.push(name); };
  addB(document.documentElement.hasAttribute("data-wf-site") || /webflow/i.test(generator), "Webflow");
  addB(/framer/i.test(generator) || q("[data-framer-hydrate-v2], #main[data-framer-hydrate-v2]") || anySrc(/framerusercontent|framer\.com\/m\//), "Framer");
  addB(/wix/i.test(generator) || window.wixBiSession, "Wix");
  addB(/squarespace/i.test(generator) || window.Static?.SQUARESPACE_CONTEXT, "Squarespace");
  addB(window.Shopify || anySrc(/cdn\.shopify\.com/), "Shopify");
  addB(/wordpress/i.test(generator) || anySrc(/\/wp-(content|includes)\//) || q("link[href*='/wp-content/']"), "WordPress");
  addB(/readymag/i.test(generator) || anySrc(/readymag/), "Readymag");
  addB(/cargo/i.test(generator) || anySrc(/cargo\.site/), "Cargo");
  addB(/ghost/i.test(generator), "Ghost");
  addB(/webstudio/i.test(generator), "Webstudio");
  addB(/kirby/i.test(generator), "Kirby");
  addB(/craft cms/i.test(generator), "Craft CMS");
  addB(/drupal/i.test(generator), "Drupal");
  addB(/hubspot/i.test(generator), "HubSpot CMS");

  const globals = [];
  const g = (cond, name) => { if (cond) globals.push(name); };
  g(window.gsap || window.TweenMax, "GSAP");
  g(window.ScrollTrigger, "GSAP ScrollTrigger");
  g(window.lenis || window.Lenis || document.documentElement.classList.contains("lenis"), "Lenis");
  g(window.__THREE__ || window.THREE, "Three.js");
  g(window.PIXI || window.__PIXI_APP__, "PixiJS");
  g(window.lottie || window.bodymovin || q("lottie-player, dotlottie-player, dotlottie-wc"), "Lottie");
  g(q("spline-viewer"), "Spline");
  g(q("[data-barba]"), "Barba.js");
  g(q(".swiper, .swiper-wrapper"), "Swiper");
  g(window.Alpine || q("[x-data]"), "Alpine.js");
  g(window.htmx || q("[hx-get], [hx-post]"), "htmx");
  g(window.anime, "anime.js");
  g(window.UnicornStudio || q("[data-us-project]"), "Unicorn Studio");

  // Asking a canvas for a context it already has returns that context, so this reads the type.
  let webgl = 0, canvas2d = 0;
  const canvases = qa("canvas");
  for (const c of canvases.slice(0, 12)) {
    let kind = "";
    try { if (c.getContext("webgl2") || c.getContext("webgl")) kind = "webgl"; } catch {}
    if (kind) webgl++; else canvas2d++;
  }

  const dom = [];
  const d = (cond, name) => { if (cond) dom.push(name); };
  d(q("dialog"), "<dialog>");
  d(q("[popover]"), "popover attribute");
  d(q("details"), "<details>");
  d(q("script[type='speculationrules']"), "Speculation Rules");
  d(q("model-viewer"), "<model-viewer>");
  d(q("video[autoplay]"), "autoplaying video");
  d(q("picture source[type='image/avif'], img[src*='.avif'], img[srcset*='.avif']"), "AVIF images");
  d(qa("svg").length > 30, "heavy inline SVG");
  d(q("link[rel='manifest']"), "web app manifest");
  d(q("meta[name='view-transition']") , "view-transition meta");
  const customTags = [...new Set(qa("*").map((e) => e.localName).filter((n) => n.includes("-") && customElements.get(n)))];
  d(customTags.length > 0, `custom elements (${customTags.slice(0, 5).join(", ")})`);

  const fonts = [...new Set([...document.fonts].filter((f) => f.status === "loaded").map((f) => f.family.replace(/^["']|["']$/g, "")))]
    // Build tools rename fonts to things like "__display_4e5b54". Strip that back to a word.
    .map((f) => f.replace(/^_+/, "").replace(/_(fallback_)?[0-9a-f]{5,8}$/i, "").replace(/_/g, " ").trim())
    .filter((f, i, all) => f && all.indexOf(f) === i && !/^(swiper|icon|fa-|font ?awesome|material|glyph|lil-gui|untitled)/i.test(f) && !/ (placeholder|fallback)$/i.test(f))
    .slice(0, 8);

  // Palette: the colors that cover the most area in the first two screens.
  const area = new Map();
  const vh = innerHeight, vw = innerWidth;
  const bump = (color, weight) => {
    const m = color.match(/rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)/);
    if (!m || (m[4] !== undefined && Number(m[4]) < 0.5)) return;
    const hex = "#" + [m[1], m[2], m[3]].map((n) => Math.round(Number(n)).toString(16).padStart(2, "0")).join("");
    area.set(hex, (area.get(hex) || 0) + weight);
  };
  const bodyStyle = getComputedStyle(document.body);
  const htmlBg = getComputedStyle(document.documentElement).backgroundColor;
  bump(bodyStyle.backgroundColor, vw * vh);
  bump(htmlBg, vw * vh * 0.5);
  let sticky = 0, fixed = 0, grids = 0, flex = 0, blend = 0, maxFont = 0;
  const els = qa("body *").slice(0, 2500);
  for (const el of els) {
    const cs = getComputedStyle(el);
    if (cs.position === "sticky") sticky++;
    if (cs.position === "fixed") fixed++;
    if (cs.display.includes("grid")) grids++;
    if (cs.display.includes("flex")) flex++;
    if (cs.mixBlendMode !== "normal") blend++;
    const r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4 || r.top > vh * 2 || r.bottom < 0) continue;
    const a = Math.min(r.width, vw) * Math.min(r.height, vh);
    bump(cs.backgroundColor, a);
    if (el.childElementCount === 0 && el.textContent.trim()) {
      bump(cs.color, a * 0.6);
      const fs = parseFloat(cs.fontSize);
      if (r.top < vh && fs > maxFont) maxFont = fs;
    }
  }
  const palette = [...area.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([hex]) => hex);
  const doc = document.documentElement;

  return {
    title: document.title.trim(),
    description: meta("description") || meta("og:description"),
    generator,
    themeColor: meta("theme-color"),
    lang: doc.lang || "",
    frameworks, builders, globals, dom, fonts, palette,
    bodyFont: bodyStyle.fontFamily.split(",")[0].replace(/["']/g, "").trim(),
    signals: {
      screens: Math.round((doc.scrollHeight / vh) * 10) / 10,
      horizontalScroll: doc.scrollWidth > vw * 1.2,
      stickyElements: sticky,
      fixedElements: fixed,
      gridContainers: grids,
      flexContainers: flex,
      blendedElements: blend,
      largestHeroTypePx: Math.round(maxFont),
      heroTypeShareOfWidth: Math.round((maxFont / vw) * 1000) / 10,
      webglCanvases: webgl,
      otherCanvases: canvas2d,
      videos: qa("video").length,
      iframes: qa("iframe").length,
      images: qa("img").length,
      domNodes: qa("*").length,
    },
  };
}

// Clicks a cookie banner's accept control so the screenshot shows the site, not the banner.
// Clear consent words are clicked anywhere. Neutral ones ("OK", "Close") only inside a cookie or consent container.
async function dismissCookieBanner(page) {
  try {
    // Any element whose whole text is a consent word: banners use buttons, links and plain spans.
    const candidates = page.getByText(COOKIE_WORDS).filter({ visible: true });
    const n = Math.min(await candidates.count(), 8);
    for (let i = 0; i < n; i++) {
      const b = candidates.nth(i);
      const text = ((await b.innerText({ timeout: 300 }).catch(() => "")) || "").trim();
      const where = await b.evaluate((el) => ({
        banner: !!el.closest("[class*=cookie i], [id*=cookie i], [class*=consent i], [id*=consent i], [class*=gdpr i], [id*=onetrust i], [aria-label*=cookie i]"),
        nearCookieText: /cookie/i.test((el.parentElement?.parentElement || el.parentElement || el).textContent.slice(0, 600)),
        control: !!el.closest("button, a, [role=button], input"),
      })).catch(() => null);
      if (!where) continue;
      const clearWord = /accept|agree|allow|akzept|accepter|aceptar|accetta/i.test(text);
      if (where.banner || where.nearCookieText || (clearWord && where.control)) {
        // Sites with custom cursors and smooth scrolling often cover the control, so a pointer
        // click can miss. Fall back to activating the element directly, then confirm it went away.
        await b.click({ timeout: 1500 }).catch(() => {});
        await page.waitForTimeout(700);
        if (await b.isVisible().catch(() => false)) {
          await b.evaluate((el) => (el.closest("button, a, [role=button]") || el).click()).catch(() => {});
          await page.waitForTimeout(900);
        }
        return !(await b.isVisible().catch(() => false));
      }
    }
  } catch {}
  return false;
}

async function shootOne(browser, url) {
  const slug = slugify(siteKey(url) || url);
  const entry = { url, key: siteKey(url), slug, ok: false, shots: {} };
  const css = [];
  const js = [];
  const resourceUrls = [];
  let cssBytes = 0, jsBytes = 0, transfer = 0, requests = 0;

  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, colorScheme: "light" });
  const page = await context.newPage();
  page.on("response", async (res) => {
    try {
      requests++;
      const u = res.url();
      resourceUrls.push(u);
      const type = (res.headers()["content-type"] || "").toLowerCase();
      const len = Number(res.headers()["content-length"] || 0);
      transfer += len;
      if (type.includes("text/css") && cssBytes < 6e6) { const t = await res.text(); cssBytes += t.length; css.push(t); }
      else if (/javascript|ecmascript/.test(type) && jsBytes < 14e6) { const t = await res.text(); jsBytes += t.length; js.push(t); }
    } catch {}
  });

  try {
    const res = await page.goto(url, { waitUntil: "domcontentloaded", timeout: timeoutMs });
    entry.status = res?.status() ?? 0;
    entry.server = res?.headers()["server"] || "";
    entry.poweredBy = res?.headers()["x-powered-by"] || "";
    await page.waitForLoadState("load", { timeout: 15000 }).catch(() => {});
    await page.waitForLoadState("networkidle", { timeout: 6000 }).catch(() => {});
    // Many of these sites open with a loader or an intro. Give it time to finish.
    await page.waitForTimeout(settleMs);
    entry.cookieBannerDismissed = await dismissCookieBanner(page);
    entry.finalUrl = page.url();

    await page.screenshot({ path: join(out, "shots", `${slug}-hero.jpg`), type: "jpeg", quality: 82 });
    entry.shots.hero = `shots/${slug}-hero.jpg`;

    const info = await page.evaluate(inspect);
    const inlineCss = await page.evaluate(() => [...document.querySelectorAll("style")].map((s) => s.textContent).join("\n") + [...document.querySelectorAll("[style]")].slice(0, 400).map((e) => e.getAttribute("style")).join(";"));
    const inlineJs = await page.evaluate(() => [...document.querySelectorAll("script:not([src])")].map((s) => s.textContent).join("\n").slice(0, 2e6));
    const html = await page.content();

    // Scroll with the wheel so scroll-linked effects and lazy sections run as they would for a visitor.
    await page.mouse.move(720, 450);
    for (let i = 0; i < 9; i++) { await page.mouse.wheel(0, 150); await page.waitForTimeout(110); }
    await page.waitForTimeout(1400);
    const moved = await page.evaluate(() => Math.round(scrollY || document.scrollingElement?.scrollTop || 0));
    await page.screenshot({ path: join(out, "shots", `${slug}-scroll.jpg`), type: "jpeg", quality: 80 });
    entry.shots.scroll = `shots/${slug}-scroll.jpg`;
    for (let i = 0; i < 14; i++) { await page.mouse.wheel(0, 160); await page.waitForTimeout(100); }
    await page.waitForTimeout(1400);
    await page.screenshot({ path: join(out, "shots", `${slug}-deep.jpg`), type: "jpeg", quality: 80 });
    entry.shots.deep = `shots/${slug}-deep.jpg`;
    info.signals.nativeScroll = moved > 200;

    const allCss = css.join("\n") + "\n" + inlineCss;
    const allJs = js.join("\n") + "\n" + inlineJs;
    const urlBlob = resourceUrls.join("\n");
    const libs = new Set(info.globals);
    for (const lib of LIBS) {
      if ((lib.url && lib.url.test(urlBlob)) || (lib.js && lib.js.test(allJs)) || (lib.css && lib.css.test(allCss)) || (lib.js && lib.js.test(html))) libs.add(lib.name);
    }
    if (libs.has("React Three Fiber")) libs.add("Three.js");
    const hosting = [];
    const h = `${entry.server} ${entry.poweredBy} ${JSON.stringify(res?.headers() || {})}`;
    if (/vercel/i.test(h)) hosting.push("Vercel");
    if (/netlify/i.test(h)) hosting.push("Netlify");
    if (/cloudflare/i.test(entry.server)) hosting.push("Cloudflare");
    if (/github\.com/i.test(entry.server)) hosting.push("GitHub Pages");

    Object.assign(entry, {
      ok: true,
      title: info.title,
      description: info.description,
      stack: {
        frameworks: info.frameworks,
        builders: info.builders,
        libraries: [...libs].sort(),
        css: CSS_FEATURES.filter(([, re]) => re.test(allCss)).map(([n]) => n),
        platform: [...JS_FEATURES.filter(([, re]) => re.test(allJs)).map(([n]) => n), ...info.dom],
        hosting,
        generator: info.generator,
      },
      fonts: info.fonts,
      bodyFont: info.bodyFont,
      palette: info.palette,
      themeColor: info.themeColor,
      signals: { ...info.signals, requests, cssKb: Math.round(cssBytes / 1024), jsKb: Math.round(jsBytes / 1024) },
    });
    // A page that answered with an error or a bot check is not the site.
    const blocked = entry.status >= 400 || /just a moment|attention required|access denied|verify you are human|security check(point)?|are you a robot/i.test(info.title);
    if (blocked) { entry.ok = false; entry.error = `blocked or error page (HTTP ${entry.status}, title "${info.title}")`; }
  } catch (e) {
    entry.error = e.message.split("\n")[0];
  }
  await context.close();

  if (entry.ok && mobile) {
    const m = await browser.newContext({
      viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
    });
    const mp = await m.newPage();
    try {
      await mp.goto(entry.finalUrl || url, { waitUntil: "domcontentloaded", timeout: timeoutMs });
      await mp.waitForLoadState("load", { timeout: 12000 }).catch(() => {});
      await mp.waitForTimeout(Math.min(settleMs, 3000));
      await dismissCookieBanner(mp);
      await mp.screenshot({ path: join(out, "shots", `${slug}-mobile.jpg`), type: "jpeg", quality: 72 });
      entry.shots.mobile = `shots/${slug}-mobile.jpg`;
    } catch (e) {
      entry.mobileError = e.message.split("\n")[0];
    }
    await m.close();
  }

  // Repeats and near-empty frames: say so, because "ok" only means the page answered.
  const size = (k) => (entry.shots[k] ? statSync(join(out, entry.shots[k])).size : 0);
  if (entry.ok) {
    const same = (a, b) => entry.shots[a] && entry.shots[b] && readFileSync(join(out, entry.shots[a])).equals(readFileSync(join(out, entry.shots[b])));
    if (same("scroll", "deep")) delete entry.shots.deep;
    if (same("hero", "scroll")) { delete entry.shots.scroll; entry.notes = [...(entry.notes || []), "the page did not move when scrolled"]; }
    if (size("hero") < 22000) entry.notes = [...(entry.notes || []), "the first screen is nearly empty: likely a loader, an intro gate or a blank page. Look at it before keeping the site"];
    if (mobile && !entry.shots.mobile) entry.notes = [...(entry.notes || []), `no phone screenshot (${entry.mobileError || "capture failed"})`];
  }
  return entry;
}

const manifestPath = join(out, "shots.json");
const manifest = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, "utf8")) : [];
const browser = await chromium.launch();
const queue = [...urls];
let failed = 0;
await Promise.all(
  Array.from({ length: Math.min(concurrency, queue.length) }, async () => {
    while (queue.length) {
      const url = queue.shift();
      const entry = await shootOne(browser, url);
      const i = manifest.findIndex((e) => e.key === entry.key);
      if (i >= 0) manifest[i] = entry; else manifest.push(entry);
      writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
      if (entry.ok) {
        const s = entry.stack;
        console.log(`ok    ${url}\n      ${[...s.builders, ...s.frameworks, ...s.libraries].join(", ") || "no framework or library detected"}`);
        for (const n of entry.notes || []) console.log(`      note: ${n}`);
      } else {
        failed++;
        console.log(`FAIL  ${url}\n      ${entry.error}`);
      }
    }
  }),
);
await browser.close();
console.log(`\n${urls.length - failed} of ${urls.length} captured. Details: ${manifestPath}`);
