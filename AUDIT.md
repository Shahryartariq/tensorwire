# Audit, 24 December 2026

An audit of the whole site at commit `bb85eeb`, and what was done about each finding on the branch `hardening/2026-12-24`. Line numbers in "Where" are those of `bb85eeb`, so `git show bb85eeb:<file>` shows the code described.

## What this project is

Tensorwire shows the day's AI news on one page, for people who follow AI and don't want to read the same story in ten places. It reads 58 public feeds every hour, groups reports of the same news, and lists every source under each story. It is a Next.js 16 app in TypeScript on Vercel. It has no database, no accounts, no API keys and no forms apart from search.

**User flows:** front page and older pages; From the labs; eight topics; a page per source; the sources page; search; the reader view with text size, typeface and theme; theme switch; "new since your last visit"; Tensorwire's own RSS feed; 404 and error pages. All of them were finished: there are no TODOs, dead buttons or empty handlers.

## Baseline, before any change

| Check | Result |
|---|---|
| Install, build, lint, type check | Pass |
| `npm audit --audit-level=high` | **Fails**: 1 high (domutils) |
| Unit tests | 87 of 88 on Windows (line endings) |
| Browser tests | 94 pass, 3 skipped, **1 fails** (front page pager, see M13) |

## Findings

### High

| Id | Where | What was wrong | Fix | Status |
|---|---|---|---|---|
| H1 | `package-lock.json` | `domutils`, used by sanitize-html, had a high severity advisory, so CI's audit step failed. | Update it. | Fixed |
| H2 | `src/lib/load.ts:86` | Next.js puts the function's source text in the cache key, and pages and route handlers are bundled apart. The pages and `feed.xml` therefore each kept their own copy and read all 58 feeds for it. | Give the function the same text everywhere, so there is one shared copy. | Fixed |
| H3 | `src/lib/load.ts:75` | Every visitor who arrived while the copy was old started another refresh. 20 visitors at once meant 1,160 feed downloads, and in an outage every view started one more. | One refresh at a time, and a minute's pause after a failed one. | Fixed |
| H4 | `src/lib/text.ts:13`, `src/lib/reader.ts:33` | Cleaning feed text took quadratic time on broken input. 200,000 `<` characters held the server for 39 seconds, and 10,000 spaces in a reader page for over 100 seconds. One bad post in one feed could stop the site. | Read the text in one pass, and cap the patterns that repeat. | Fixed |
| H5 | `src/lib/cluster.ts:50` | Any rare word counted as a name, so unrelated stories were joined. On the live wire about 14 of 33 groups were wrong, for example two stories that shared "asking" and "questions". | Tell names from ordinary words by how the wire writes them, and ask more of ordinary words. One borderline group of 19 is left. | Fixed |
| H6 | `src/lib/sources.ts:140`, `:238` | GitHub's AI feed now redirects to all of GitHub's posts, and The Register's AI feed held only 2 stories. | Read the feeds that still carry their AI posts, filtered by their own tags. | Fixed. The Register's new address is not tested from Vercel until the preview runs. |

### Medium

| Id | Where | What was wrong | Fix | Status |
|---|---|---|---|---|
| M1 | `src/lib/feeds.ts:77`, `src/lib/load.ts:75` | A feed that failed once lost all its stories for an hour. Hacker News often answers 502. | Try once more with a longer limit, then keep the stories from the last good check and say so on the source pages. | Fixed |
| M2 | `src/app/feed.xml/route.ts:7`, `src/app/sitemap.ts:9` | In an outage the RSS feed was published empty, which can make feed readers drop or repeat stories. Both files were also saved copies that lagged behind the pages; the live sitemap was 5.4 hours old. | Build both from the current news. Answer 503 when there is none. | Fixed |
| M3 | `src/app/error.tsx:12` | "Try again" drew the same failed page again without asking the server. | Use `retry`, which fetches it. | Fixed |
| M4 | `src/components/NewSince.tsx:5` | One saved time for the whole site: a look at one topic marked the front page as read. | Save a time per list. | Fixed |
| M5 | `src/proxy.ts:53` | 404 pages, and pages the browser loads ahead, were sent without the Content Security Policy. | Send it with every page. | Fixed |
| M6 | `src/lib/site.ts:19` | A `SITE_URL` that isn't a valid address took down every page. | Ignore it and use the default. | Fixed |
| M7 | `src/lib/load.ts:118` | Search missed stories because of an apostrophe, an accent, a hyphen, or the punctuation in a pasted headline. | Compare both sides in the same plain form. | Fixed |
| M8 | `src/components/Frame.tsx:48` | On phones the current section's tab was off screen for the later topics, such as Business. | Scroll it into view. | Fixed |
| M9 | `src/components/ThemeSwitch.tsx:31`, `src/components/ReaderControls.tsx:47` | The theme switch and reader settings did nothing when the browser blocks storage. | Keep the choice in memory for the visit. | Fixed |
| M10 | `src/app/globals.css:505`, `:123` | A long web address in a headline made the page wider than the screen. | Let long words break. | Fixed |
| M11 | `src/app/globals.css:714` | The browser laid out all 50 stories before showing the first. | Lay out a story when it comes near the screen. | Fixed |
| M12 | `src/lib/feeds.ts:145` | The sample news was grouped again on every request, which made the browser tests slow. | Group it once. | Fixed |
| M13 | `next.config.ts` | On a busy server, Next.js's own gzip step can stop halfway through a page. "Older stories" then did nothing: 20 to 47 of 60 clicks failed with 8 visitors at once. Vercel compresses at its edge, so the live site shouldn't be affected, and 13 tries on it all worked. | Turn that step off and leave compression to the host. 0 of 180 clicks fail. | Fixed |

### Low

| Id | Where | What was wrong | Fix | Status |
|---|---|---|---|---|
| L1 | `package.json:42` | It asked for Node 20.9, but sanitize-html and Vitest need 22.12. | Ask for 22.12. | Fixed |
| L2 | repository | Windows checkouts got CRLF line endings, which failed a theme test. | `.gitattributes`. | Fixed |
| L3 | `src/app/source/[slug]/page.tsx:39` | A source's page showed another outlet's time beside its own headline. | Show and sort by its own time. | Fixed |
| L4 | `src/app/globals.css:796` | Source, topic and footer links were 16 to 23 px high, which is small for a finger. | Taller tap area, same look. | Fixed. Side-panel links are still 22 to 23 px; their spacing passes WCAG 2.2. |
| L5 | `src/lib/stories.ts` | No limit on the length of a headline from a feed. | Cut at 300 characters. | Fixed |
| L6 | `vitest.config.mts:1` | `vite-tsconfig-paths` isn't needed any more. | Use Vite's own option and drop the package. | Fixed |
| L7 | Vercel settings | The live pages have no Google Analytics tag and no Search Console tag, so `GA_MEASUREMENT_ID` and `GOOGLE_SITE_VERIFICATION` look unset. | Set them on Vercel. | Deferred: only the owner can |
| L8 | `src/lib/load.ts` | The last good stories of a failed feed are kept in the server's memory, so a new server starts without them. | Keep them in a store that outlives a server. | Deferred: needs a storage service |
| L9 | `src/lib/load.ts` | With nothing cached and every feed timing out, the first visitor can wait about 70 seconds for the error page. | None planned. It takes a new deployment and a full outage at the same time. | Won't fix |
| L10 | `src/lib/cluster.ts` | Two different stories can still join when they share the same two names. One such group was on the live wire. | A stricter rule also split real groups. | Won't fix |
| L11 | `src/lib/text.ts` | Story ids are 32-bit hashes, so two stories could get the same id. With about 1,000 stories the chance is about 1 in 9,000. | Longer ids would break saved reader links. | Won't fix |
| L12 | `src/app/feed.xml/route.ts` | A story's id in the RSS feed changes when another outlet takes the lead, so a feed reader can show it twice. | Needs ids that are saved between refreshes. | Deferred: needs a storage service |
| L13 | `src/lib/feeds.ts` | Feeds are read as UTF-8 whatever they declare. All 58 are UTF-8 today. | Read the declared encoding when a feed needs it. | Deferred |
| L14 | `src/app/manifest.ts` | No 192 and 512 px PNG icons, which some phones want when a site is added to the home screen. | Add them with an install feature (see the proposals). | Deferred |

Checked and fine: no page is wider than the screen from 320 px to 1280 px; no axe violations and no console errors on 14 pages in light and dark; keyboard focus; long code, tables and links in the reader; titles, descriptions, canonical links, structured data and robots rules; no secrets in the repository; no `eval`, and feed HTML only passes through the allowlist.

## Measured before and after

| What | Before | After |
|---|---|---|
| Feed downloads for 20 visitors at once | 1,160 | 58 |
| Feed downloads for 5 views in an outage | 290 | 58 |
| `feed.xml` right after the front page was built | 7.0 s | 0.15 s |
| Cleaning 200,000 `<` characters | 39 s | Under 0.1 s |
| "Older stories" clicks that did nothing, 8 visitors at once on a local server | 20 to 47 of 60 | 0 of 180 |
| Grouping 613 live stories | 181 ms | 121 ms |
| Style and layout work on the front page, phone with a CPU slowed 4 times | 474 ms | 271 ms |

## Missing features

**Necessary:** none. Every core flow can be completed.

**Recommended, built here:** searching for a source by its name offers its page.

**Recommended, not built:**

| Proposal | Why | Effort |
|---|---|---|
| An RSS feed per topic and for the labs | Readers who follow only one topic have to take the whole feed. | Half a day |
| Save a story for later, in the browser | There is no way to keep a story once it leaves the three-week window. | 1 day |
| Hide a source or a topic, in the browser | Some readers don't want every newsletter. | 1 to 2 days |
| Install as an app, with the last page readable offline | News is often read where the connection is poor. | 1 to 2 days |
| An alert when a feed breaks | GitHub's and The Register's feeds changed without anyone noticing. A daily check could open an issue. | Half a day |
| A daily email with the top stories | Brings readers back, but needs a mail service, a database and consent handling. | 3 to 5 days |
