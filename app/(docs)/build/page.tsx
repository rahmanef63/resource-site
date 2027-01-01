import { Layers } from "lucide-react";
import { BuildShell } from "@/components/build/build-shell";
import { PageHeader } from "@/components/site/page-header";
import { JsonLd } from "@/components/site/json-ld";
import { buildPageMetadata, techArticleJsonLd } from "@/lib/seo";

const seo = {
  path: "/build",
  title: "Bundle Builder — compose your slice install command",
  description:
    "Pick the Rahman Resources slices you need and generate the matching npx rahman-resources command from your browser — framework and package manager included.",
};

export const metadata = buildPageMetadata(seo);

export default function BuildPage() {
  return (
    <>
      <JsonLd
        data={techArticleJsonLd({
          ...seo,
          section: "Catalog",
          crumb: "Bundle Builder",
        })}
      />
      <div className="border-b bg-background px-4 py-3 sm:px-6">
        <PageHeader
          compact
          eyebrow="Catalog · Build"
          title={
            <>
              <Layers className="size-4" /> Bundle Builder
            </>
          }
          description={
            <>
              Compose a slice bundle → emit{" "}
              <code className="rounded bg-muted px-1">npx rahman-resources</code> command.
            </>
          }
        />
      </div>
      <BuildShell />
    </>
  );
}
