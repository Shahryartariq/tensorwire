import { agoLong } from "@/lib/time";
import type { FeedStatus } from "@/lib/types";

const storyCount = (n: number) => (n === 1 ? "1 story" : `${n} stories`);

/** How a feed did on the last check, for the sources page. */
export function FeedNote({ feed, now }: { feed?: FeedStatus; now: number }) {
  if (!feed) return <span className="warn">Not loaded yet</span>;
  if (!feed.ok) {
    return (
      <span className="warn">
        Didn&apos;t load on the last check ({feed.error ?? "unknown error"})
        {feed.stale && `. Showing ${storyCount(feed.stories)} from ${agoLong(feed.fetchedAt, now)}.`}
      </span>
    );
  }
  return (
    <span className="ok">
      {storyCount(feed.stories)} in the last three weeks, checked {agoLong(feed.fetchedAt, now)}
      {feed.stories > 0 && (feed.readable > 0 ? `. ${feed.readable} with the full post, readable here.` : ". Summaries only.")}
    </span>
  );
}

/** On a source's own page, only when its feed had trouble. */
export function FeedWarning({ feed, now }: { feed?: FeedStatus; now: number }) {
  if (!feed || feed.ok) return null;
  return (
    <span className="warn">
      The feed didn&apos;t load {agoLong(feed.checkedAt ?? feed.fetchedAt, now)}.
      {feed.stale && ` These stories are from ${agoLong(feed.fetchedAt, now)}.`}
    </span>
  );
}
