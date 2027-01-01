import { Suspense } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { ChangelogFeedSection } from "@/features/changelog-feed";
import { releases } from "@/lib/content/changelog";
import { sanitizeEntries } from "@/lib/content/changelog/sanitize";
import { CHANGELOG_PAGE_SIZE as PAGE_SIZE } from "@/lib/content/changelog-helpers";
import { Button } from "@/components/ui/button";
import { JsonLd } from "@/components/site/json-ld";
import { buildPageMetadata, collectionPageJsonLd } from "@/lib/seo";

const seo = {
  path: "/changelog",
  title: "Changelog — CLI, MCP and slice releases",
  description:
    "Release history for the Rahman Resources CLI, MCP server, slices, and site — what changed in each release.",
};

export const metadata = buildPageMetadata(seo);

/**
 * Dogfood — `/changelog` consumes the canonical `changelog-feed` slice.
 * Paginated: release data lives in `lib/content/changelog/part-*.ts` (split
 * by line budget), concatenated by the barrel. The page-reading part is
 * wrapped in <Suspense> so `searchParams` stays cacheComponents-safe.
 */
export default function ChangelogPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string }>;
}) {
  return (
    <>
      <JsonLd data={collectionPageJsonLd({ ...seo, crumb: "Changelog" })} />
      <Suspense fallback={null}>
        <ChangelogPaged searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function ChangelogPaged({
  searchParams,
}: {
  searchParams: Promise<{ page?: string }>;
}) {
  const { page: pageParam } = await searchParams;
  const totalPages = Math.max(1, Math.ceil(releases.length / PAGE_SIZE));
  const page = Math.min(Math.max(1, Number(pageParam) || 1), totalPages);
  const start = (page - 1) * PAGE_SIZE;
  const entries = sanitizeEntries(releases.slice(start, start + PAGE_SIZE));

  return (
    <>
      <h1 className="sr-only">Changelog</h1>
      <ChangelogFeedSection
        eyebrow="Release notes"
        title="Changelog"
        subtitle={`What changed in each rr release — page ${page} of ${totalPages}. Full prose history in CHANGELOG.md.`}
        entries={entries}
        sortDescending
        layout="timeline"
      />
      <Pager page={page} totalPages={totalPages} />
    </>
  );
}

function Pager({ page, totalPages }: { page: number; totalPages: number }) {
  if (totalPages <= 1) return null;
  const href = (p: number) => (p <= 1 ? "/changelog" : `/changelog?page=${p}`);

  return (
    <nav
      aria-label="Changelog pages"
      className="mx-auto flex max-w-4xl items-center justify-between gap-3 px-4 pb-16 sm:px-6 sm:pb-20"
    >
      {page > 1 ? (
        <Button asChild variant="outline" size="default">
          <Link href={href(page - 1)}>
            <ChevronLeft className="size-4" /> Newer
          </Link>
        </Button>
      ) : (
        <Button variant="outline" size="default" disabled>
          <ChevronLeft className="size-4" /> Newer
        </Button>
      )}

      <span className="text-xs tabular-nums text-muted-foreground">
        Page {page} / {totalPages}
      </span>

      {page < totalPages ? (
        <Button asChild variant="outline" size="default">
          <Link href={href(page + 1)}>
            Older <ChevronRight className="size-4" />
          </Link>
        </Button>
      ) : (
        <Button variant="outline" size="default" disabled>
          Older <ChevronRight className="size-4" />
        </Button>
      )}
    </nav>
  );
}
