---
name: add-news-source
description: Add, change, replace or remove a news source or RSS/Atom feed on Tensorwire. Use it whenever a task touches src/lib/sources.ts or its sample data, including "add Anthropic to the site", "this feed is dead", "The Register shows no stories", or "too many off-topic posts from X".
---

# Add or change a news source

A source is one entry in `SOURCES` (`src/lib/sources.ts`). The rest of the site is built from that list: the source's page, the sources page, the sitemap and the RSS feed. Most of the work is choosing the right feed and keeping its off-topic posts out.

## 1. Check the feed before writing any code

Fetch it and look at the raw items. A feed that answers can still be the wrong one, so check that:

- it answers `200` itself. A redirect often means the feed moved or now covers every topic: GitHub's AI feed started to redirect to all of its posts, and the site kept reading it without an error.
- the newest item is recent, and there are more than a few of them.
- every item has a title, a link and a date. Items without a date are dropped.
- it answers well within 10 seconds. A slower feed gets one more try, with 20.
- it is the publisher's own public feed. Tensorwire never scrapes websites, and the reader view shows only text from the feed. If there is no feed, leave the source out.

Some publishers block Vercel's servers but not your computer. You can only rule that out on a Vercel preview, on its `/sources` page, so say in the pull request whether you did.

## 2. Add the entry

- Put it with its `kind`. Labs come first, because when two sources link the same article, the first one in the list keeps it. `lab` also marks its posts as official, so use it only for a company writing about its own work.
- `about` is one or two plain sentences, shown on the source's page.
- Add `include` when the feed covers more than AI. Use the helpers at the top of the file: `hasCategory` when the feed tags its posts, `mentionsAi` when it doesn't.
- Add `summaries: false` when the descriptions are image captions or boilerplate.
- Add `digest: true` for a newsletter that covers many stories in one post. Without it, one post joins unrelated stories together.

Keep the slug when you replace a feed. It is part of the page's address, and search engines and readers have saved it.

## 3. Add sample data and tests

The tests never use the network. Add a few real items to `src/lib/fixtures/snapshot.json`, with dates inside the snapshot's window (see `capturedAt` and `note` in that file). When you write an `include` rule, add a test to `src/lib/lib.test.ts` with one real post it keeps and one it drops.

## 4. Update the README

It gives the number of feeds in several places and names every source in a table. Update both when the list changes.

## 5. Check it

Run `npm run lint`, `npm run typecheck` and `npm test`. Then run `npm run dev` with live feeds and read three pages: `/source/<slug>` for off-topic posts, `/sources` for the feed's state, and `/` for stories that were wrongly grouped with the new source's posts.
