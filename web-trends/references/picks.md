# picks.json

The one file you write. `build-gallery.mjs` checks it, merges it with the captures and renders the gallery. Screenshots, the full detected stack, fonts, palette and page signals are added from `shots.json`, so do not copy them in.

## Shape

```json
{
  "headline": "Grids are loud again",
  "summary": "Two or three sentences on what this run shows. Plain statements a reader could check against the picks.",
  "topic": "",
  "trends": [
    {
      "name": "The grid as decoration",
      "what": "What the pattern is and how it shows up, in two or three sentences.",
      "try": "One concrete way to use it in your own work.",
      "sites": ["https://example.studio/", "https://another.example/"]
    }
  ],
  "sites": [
    {
      "url": "https://example.studio/",
      "name": "Example Studio",
      "by": "Design and build by Some Agency",
      "why": "What is unusual about it, from the screenshots.",
      "steal": "The one layout idea or technique worth lifting.",
      "built": "How the standout effect is made.",
      "highlights": ["GSAP ScrollTrigger", "Three.js", "container queries"],
      "tags": ["portfolio", "oversized type", "visible grid"]
    }
  ],
  "tech": [
    {
      "name": "corner-shape",
      "kind": "css",
      "status": "Chrome and Edge 139+. Not in Safari or Firefox.",
      "readiness": "partial",
      "what": "What it is, in a sentence or two, for someone who has not heard of it.",
      "why": "Why it is worth attention this month.",
      "try": "The first thing to do with it.",
      "code": ".card {\n  border-radius: 2rem;\n  corner-shape: squircle;\n}",
      "url": "https://primary.source/post",
      "date": "2026-12-02",
      "links": [{ "label": "MDN", "url": "https://developer.mozilla.org/..." }],
      "seenOn": ["https://example.studio/"]
    }
  ]
}
```

## Fields

### Top level

| Field | Required | Notes |
|---|---|---|
| `headline` | yes | The run's title, set very large. Eight words or fewer. Make it the main finding ("Scroll is the new page transition"), not a label ("Web Trends Roundup"). |
| `summary` | yes | Two or three sentences. What a reader who stops here should know. |
| `topic` | no | The focus, if the run had one. Goes into the folder name and the page header. |

### sites

| Field | Required | Notes |
|---|---|---|
| `url` | yes | The exact URL you passed to `shoot.mjs`. It is how the entry finds its capture. |
| `name` | yes | The site or company name, not the page title. |
| `by` | no | The studio or person who made it, when the site or gallery credits one. |
| `why` | yes | One to three sentences. See below. |
| `steal` | yes | One or two sentences. Shown in bold. |
| `built` | yes | One to three sentences. |
| `highlights` | recommended | Up to four strings copied exactly from the site's detected stack in `shots.json` (any of `frameworks`, `builders`, `libraries`, `css`, `platform`), chosen because they produce something you can see. These show as "Key tech". One or two honest ones beat four that pad the row. The builder warns about a highlight that was not detected. |
| `tags` | yes | One to five, lowercase. They become the filter buttons. Reuse tags across sites so the filter groups them: about two thirds site kind and style (`portfolio`, `product`, `editorial`, `e-commerce`, `minimal`, `brutalist`, `dark`), the rest layout and technique (`oversized type`, `visible grid`, `horizontal scroll`, `scroll-driven`, `3d`, `bento`). |
| `sources` | no | Filled in from the gather step when omitted. |

### trends

Three to five. `sites` lists the URLs of picked sites that show the pattern, at least two each. A pattern only one site shows is a note for that site's `why`.

### tech

| Field | Required | Notes |
|---|---|---|
| `name` | yes | The feature, library or tool. |
| `kind` | yes | One of: `css`, `html`, `javascript`, `browser api`, `browser release`, `library`, `framework`, `tool`, `technique`, `standard`. |
| `status` | yes | Where it stands, in one short line: which browsers and versions, or which release. Checked against the primary source, not recalled. |
| `readiness` | yes | `ready`: works in all current major browsers, or a stable release you can adopt today. `partial`: ships in some browsers, or is usable with a fallback. `early`: behind a flag, an origin trial, a proposal, or a pre-release. It sets the badge color. |
| `what` | yes | For a reader who has not heard of it. |
| `why` | yes | Why now: what changed this month, or what it replaces. |
| `try` | no | A first step. |
| `code` | no | A short sample, under 12 lines, that shows the idea. Use `\n` for line breaks. Leave it out for news that has no code shape (a browser release, a tool). |
| `url` | yes | The primary source: the vendor post, the release notes, the repo. Not a newsletter redirect. |
| `date` | no | When the news happened, `YYYY-MM-DD`: the day the feature shipped or the release came out. When the pick is an article or demo about something older, use the article's date. |
| `links` | no | One to three more, such as MDN, a demo, the Baseline page. |
| `seenOn` | no | URLs of picked sites that visibly use this. Leave it out when the only evidence is that the feature sits somewhere in the site's shipped code. |

## Writing the site notes

Write for a developer who is scanning for ideas. Three fields, three different jobs.

**`why` is what you see.** Name the thing that makes the site different from the last fifty you looked at, in terms someone could check against the screenshot. Sizes, positions, counts and colors beat adjectives.

- Weak: "A bold, immersive portfolio with striking typography and smooth interactions."
- Better: "The studio's name runs edge to edge across the top, cropped so the letters are cut off at the top, and the navigation sits on the baseline under it as six evenly spaced columns. The rest of the first screen is empty except for one line of copy."

**`steal` is what to take.** One idea, small enough to try this week, stated as the idea and not as praise. If the best thing about a site needs a 3D artist and a month, pick the second-best thing.

- Weak: "Great use of whitespace."
- Better: "Put the nav on the same grid lines as the content below it and draw those lines as 1px rules, so the grid becomes the decoration."

**`built` is how.** Start from the detected stack and the signals, then connect them to what you saw. Say which library or CSS feature most likely produces the standout effect, and what the plain-CSS or lighter route would be when there is one. Mark guesses as guesses.

- Weak: "Built with Nuxt, GSAP, Lenis and Three.js."
- Better: "A Nuxt site. The diagonal line and the hover distortion are drawn on two WebGL canvases with Three.js, and Lenis smooths the scroll that GSAP ScrollTrigger pins sections against. The grid itself is plain CSS grid with subgrid, which is the part worth copying."

## Writing the trends

A trend is a claim across sites, so it should survive someone opening the sites it cites. Name it for what it looks like ("Navigation as a full-width table"), say what it is and how it varies between the sites, and give a way to try it. Avoid trends that are always true ("big type", "dark mode") unless this run shows a specific new turn on them.

## Writing the tech

Lead with what it lets you do, not with the spec name. State support exactly as the source does and stop there: no predictions about when other browsers will ship. A good `why` names what the feature replaces ("the JavaScript you wrote to measure a textarea") or what just changed ("Firefox 14x shipped it last week, which makes it Baseline").

## Voice

American English. Short sentences, active voice, no hype words. No em dashes: the builder rejects them, so use a period or a comma. Skip "stunning", "seamless", "cutting-edge" and the like. If a site is on the list, it is already good. Say why.
