---
name: web-trends
description: Find what is new and trending on the web right now, in both design and technology, and build an HTML gallery of it. Pulls sites from design galleries (Awwwards, Httpster, Hover States, Minimal Gallery and others) and news from browser vendors, Baseline, front-end newsletters, Hacker News and GitHub trending, then screenshots each picked site, detects how it is built (framework, motion and 3D libraries, modern CSS and platform features, fonts, palette), and writes up why each site stands out, what layout or technique is worth stealing, the trends across the picks, and the new web tech worth knowing with its browser-support status. Takes an optional focus such as "portfolios", "SaaS landing pages", "brutalist" or "scroll animation". Remembers what it has already shown, so every run is new. Use whenever the user asks for trending or interesting websites, web design inspiration, cool or unusual layouts, "what's new in web design", "what's trending in CSS / front-end / web tech", "what's new on the web platform", "find me sites like X to get ideas from", a design or front-end trend roundup, or /web-trends, even when they ask for only the design half or only the tech half.
user-invocable: true
argument-hint: "[focus, e.g. portfolios | saas landing pages | brutalist] [--sites N] [--tech N] [--design-only | --tech-only] [--include-seen] [--inline]"
---

# Web trends

Produces one gallery page per run: a short read on the trends, 8 to 12 sites with screenshots and notes, and 5 to 8 pieces of new web tech. The reader is a front-end developer who wants ideas they can use: what to look at, what to borrow, and what the platform can do now that it could not a year ago.

Three scripts do the mechanical work. You do the judging and the writing, which is the part that matters.

- **`scripts/gather.mjs`** reads every source in `assets/sources.json` once and writes `digest.md`: candidate sites merged across galleries, and recent tech items by source. It leaves out anything an earlier gallery already showed.
- **`scripts/shoot.mjs`** opens each shortlisted site in a real browser, takes four screenshots (first screen, scrolled, further down, phone), and reads the stack from the code the site ships.
- **`scripts/build-gallery.mjs`** checks your `picks.json`, merges it with the captures, writes the gallery to `~/web-trends/<date>[-<focus>]/index.html`, and records what was shown.

## Step 1: Scope

Read the request for:

- **Focus.** Any phrase that narrows the run: a kind of site (portfolios, e-commerce, SaaS landing pages, editorial), a style (brutalist, minimal, dark), or a technique (scroll animation, 3D, typography). No focus means a general run.
- **Size.** 10 sites and 6 tech picks unless told otherwise (`--sites`, `--tech`).
- **Half.** `--design-only` or `--tech-only`, or wording like "just the CSS news". Default is both.
- **Repeats.** `--include-seen`, or "show me everything, including ones I've seen", turns off the history filter.

Say the scope in one line ("General run: 10 sites, 6 tech picks, skipping anything shown before") and start. Do not ask questions you can default.

## Step 2: Set up (first run only)

```bash
[ -d <skill-dir>/node_modules/playwright ] || npm ci --prefix <skill-dir> --no-audit --no-fund
(cd <skill-dir> && npx playwright install chromium)   # does nothing if Chromium is already there
```

Requires Node 20 or newer.

## Step 3: Gather

Use a fresh temporary folder as the run folder. It holds working files, not the result.

```bash
RUN=$(mktemp -d -t web-trends)
node <skill-dir>/scripts/gather.mjs --out "$RUN" --topic "<focus>"      # omit --topic for a general run
```

Other options: `--lens design|tech` for half a run, `--days N` to widen or narrow the tech window (default 14), `--include-seen`. It takes a few seconds.

Read all of `$RUN/digest.md`. It is long on purpose (around 70 KB, so read it in two or three parts): the choice is yours, and you need the whole field to make it. A source that failed is listed at the end. Carry on without it and mention it in the final report.

The window is a default, not a wall. Slow feeds such as Baseline and the browser vendor blogs use a longer window of their own, and a feed with nothing recent still shows its latest three items. Every item carries its date. Something a few weeks older than the window is a fair pick when it is the most useful news in the digest, such as a feature reaching every browser. Say when it happened.

## Step 4: Shortlist sites

Pick about one and a half times the number you need (16 for a run of 10), because some will not survive a look.

- **Start with sites more than one gallery picked.** Independent editors agreeing is the best trending signal in the digest.
- **Then go for range.** Galleries lean toward agency and designer portfolios with WebGL intros. A good run also has a product site, something editorial or content-heavy, a shop, and something odd. Ten variations of one idea teach less than ten different ideas.
- **With a focus, hold to it.** Sources marked "matches the topic" are the place to start. If the digest is thin for the focus, add candidates with a web search ("best <focus> websites 2026", gallery category pages) rather than padding with off-topic sites.
- **Skip the non-sites.** Galleries also link to sponsors, templates, tools and their own products. A font foundry's shop is a site. A banner for a UI kit is not.
- **Names-only entries** come from galleries that link to their own detail pages. If one looks worth it, find the site's real URL with a quick search before shortlisting it.

## Step 5: Capture

```bash
node <skill-dir>/scripts/shoot.mjs --out "$RUN" <url> <url> ...
```

Two to three minutes for 16 sites, so run it in the background if you have other reading to do. It prints one line per site with the detected stack, and writes `$RUN/shots.json` plus `$RUN/shots/<site>-{hero,scroll,deep,mobile}.jpg`. A site that fails (timeout, bot check, error page) is marked and should be dropped. Do not retry with tricks: the scripts identify themselves honestly, and a site that refuses automated visitors has said no.

"ok" means the page answered, not that the capture is good. The script adds a `note:` line when the first screen is nearly empty, the page did not scroll, or the phone shot failed, but it cannot see a loader drawn on a busy background. That is what Step 6 is for. A site caught mid-intro is worth one more attempt with `--settle-ms 9000`.

Running it again adds new URLs to the same `shots.json` and replaces the entry and images for a URL it already holds.

## Step 6: Look, then choose

**Look at the screenshots before writing a word about a site.** Read each shortlisted site's `-hero.jpg`, and its `-scroll.jpg` or `-deep.jpg` when the first screen is mostly an intro. A gallery's praise and a detected stack do not tell you what a site looks like, and notes written without looking come out generic ("bold typography, smooth animations") and sometimes wrong.

Drop a site when the capture shows a loader that never finished, a blank or broken first screen, a consent wall, an "Enter" gate with nothing behind it in the later shots, or simply a site that turns out ordinary. Keep the best N. Then, for each keeper, read its `shots.json` entry: `stack` (frameworks, builders, libraries, CSS features, platform features), `fonts`, `palette`, and `signals` (page length in screens, whether it scrolls sideways or takes over scrolling, sticky and grid counts, largest type on the first screen, WebGL canvases).

One caution about the stack: it lists what is present in the shipped code. A site built with Tailwind or Framer ships CSS for features it may never use, and a bundled library may power one small widget. Use detection as evidence for what you can see, not as a list to repeat. The signals have blind spots too: `largestHeroTypePx` measures text, so a wordmark drawn as SVG or on a canvas does not register. Trust the screenshot over the number.

## Step 7: Pick the tech

From the digest's tech section, choose what a front-end developer would want to hear about this month. In rough order of value:

1. **Platform features that just became usable.** The Baseline feed and browser release posts. "Newly available in all major browsers" changes what you can ship, which makes it the most useful kind of news.
2. **Things several sources are talking about at once.** A feature that shows up in a newsletter, a vendor post and a Hacker News thread is trending by definition.
3. **Libraries, frameworks and tools with a real release or a sharp rise**, where the release changes how people build.
4. **Techniques**: a demo or article that shows a new way to do something visual.

Leave out items that are not about building for the web, even when they are popular (GitHub trending is mostly AI agents now), and anything listed under "already covered" unless something new happened to it.

**Check every pick against its primary source before writing its status.** Fetch the linked post or the feature's Baseline or MDN page and read what shipped, where, and when. Baseline feature pages have IDs that cannot be guessed from the feature's name, so take the link from the digest or from the page's own search rather than building the URL. If a source cannot be fetched, say so in the status ("per the release notes, announcement not read") and in the final report. Browser support moves every month and memory of it goes stale, so a status line written from recall is the most likely thing in the gallery to be wrong. If a newsletter link is a redirect, follow it and cite the destination.

**Tie tech to sites where the captures allow it.** If a picked site visibly uses a tech pick (a corner shape you can see, a library that clearly drives the motion), list that site in `seenOn`. A feature with a live example is far more convincing than a feature with a spec link. Detection alone is not enough here: a feature that sits unused in a site builder's stock CSS is not an example of anything, so leave `seenOn` empty rather than stretch it.

For `--design-only`, skip this step. For `--tech-only`, skip steps 4 to 6 and pick 10 to 12 tech items instead.

## Step 8: Write picks.json

Read **`references/picks.md`** for the file's shape and for what makes each field good, then write `$RUN/picks.json`. In short: every site gets `why` (what you see that is unusual), `steal` (one thing a reader could lift for their own work), `built` (how the standout effect is made, from the detected stack), `highlights` and `tags`. Trends are patterns at least two of the picked sites share. Each tech pick says what it is, why now, where support stands, and a first step, with a short code sample when one helps.

The trends come last even though the page shows them first. Write the sites, then read your own notes for what repeats.

## Step 9: Build and open

```bash
node <skill-dir>/scripts/build-gallery.mjs --run "$RUN"
open ~/web-trends/<date>[-<focus>]/index.html      # macOS; xdg-open on Linux
```

The builder refuses to write anything while `picks.json` has errors, and prints each one with the entry it belongs to. Fix them and run it again. Warnings do not block, but read them: a highlight that was not detected on the site, or a trend backed by one site, usually means a claim needs another look.

Options: `--inline` embeds the screenshots so the gallery is a single file that can be sent to someone, `--out <dir>` writes elsewhere, `--check` validates without writing, `--no-history` builds without recording the picks as shown (use it for a throwaway or test run).

## Step 10: Report

Keep the terminal report short. The gallery is the deliverable.

```
Web trends, <date>: <path to index.html>

Trends
- <trend>: <one line>
- ...

Sites (<n>): <name>, <name>, <name>, ...
Tech (<n>): <name>, <name>, ...

Cut after a look: <site (reason), site (reason)>
<Anything that went wrong: sources that failed, sites that blocked the capture, tech sources that could not be read.>
```

## History

`~/.claude/web-trends/seen.json` records every site and tech item a gallery has shown, with the date, and the list of past runs. `gather.mjs` filters against it and `build-gallery.mjs` adds to it. To let something come back, delete its entry. To start over, delete the file. A run with `--include-seen` ignores it without changing it.

## Sources

`assets/sources.json` is the list of galleries and feeds, with a note at the top explaining each field. Edit it freely: add a gallery the user likes, remove one that went stale. A source that fails or returns nothing is reported by the gather step and skipped, so a dead source never blocks a run. If the same source fails on several runs, tell the user and suggest removing it.

## Notes

- **Judge by looking.** The value of this skill over a list of links is that someone looked at each site and said what is interesting about it. Every `why` should be something a reader can verify from the screenshot.
- **Be specific about technique.** "Uses GSAP" is a fact from a detector. "The section headings pin while the cards scroll under them, which is GSAP ScrollTrigger pinning, and CSS `position: sticky` would do the same job" is something a reader can use.
- **Say when you are inferring.** The detector reports what is shipped, and how an effect is built is often a reasoned guess from that. Write "likely" when it is.
- **Nothing is published.** The gallery is a local folder. Do not upload it or its screenshots anywhere unless asked.
