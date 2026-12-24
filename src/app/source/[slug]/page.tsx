import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { FeedWarning } from "@/components/FeedNote";
import { Section } from "@/components/Section";
import { getWire, seenFrom } from "@/lib/load";
import { pageMeta } from "@/lib/site";
import { sourceBySlug } from "@/lib/sources";
import { pagedMeta, readPage } from "@/lib/paging";

export async function generateMetadata({ params, searchParams }: PageProps<"/source/[slug]">): Promise<Metadata> {
  const source = sourceBySlug((await params).slug);
  if (!source) return {};
  const path = `/source/${source.slug}`;
  const title = `Latest AI news from ${source.name}`;
  // Search results show about 160 characters; the update note goes only when it fits.
  const note = " The latest posts, updated every hour.";
  const description = source.about.length + note.length <= 160 ? source.about + note : source.about;
  return pagedMeta({ title, description, ...pageMeta(path, title, description) }, path, readPage((await searchParams).page) ?? 1);
}

export default async function SourcePage({ params, searchParams }: PageProps<"/source/[slug]">) {
  const source = sourceBySlug((await params).slug);
  const page = readPage((await searchParams).page);
  if (!source || page === null) notFound();
  const wire = await getWire();
  const feed = wire.feeds.find((f) => f.slug === source.slug);
  return (
    <Section
      wire={wire}
      clusters={seenFrom(wire.clusters, source.slug)}
      path={`/source/${source.slug}`}
      name={source.name}
      title={`Latest AI news from ${source.name}`}
      intro={<p>{source.about}</p>}
      extra={
        <p className="band-links">
          <a href={source.homepage} rel="noopener">
            Visit {source.name}
          </a>
          <FeedWarning feed={feed} now={wire.now} />
        </p>
      }
      emptyText={`Nothing from ${source.name} in the last three weeks.`}
      page={page}
    />
  );
}
