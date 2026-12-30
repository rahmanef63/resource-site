"use client";

import * as React from "react";
import { usePathname } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ThreeColumnLayoutAdvanced } from "@/components/previews/three-column/ThreeColumnLayout";
import { MobileMenuDrawer } from "@/features/dashboard-shell";
import { DocsSidebar } from "./docs-sidebar";
import { buildSections } from "./docs-sidebar/build-sections";
import { sectionsToNav } from "./docs-sidebar/to-nav";
import { FeatureProvider, useFeatureContext } from "./feature-context";
import { FeatureBar } from "./feature-bar";

/** Universal three-column shell for all docs pages.
 *  - Left  : DocsSidebar (collapsible, persists)
 *  - Center: optional FeatureBar (tabs + responsive controls) + page content
 *  - Right : optional Inspector (closed by default, controlled by feature manifest)
 */
export function DocsShell({ children }: { children: React.ReactNode }) {
  return (
    <FeatureProvider>
      <DocsShellInner>{children}</DocsShellInner>
    </FeatureProvider>
  );
}

function DocsShellInner({ children }: { children: React.ReactNode }) {
  const { manifest, activeTab, rightOpen, setRightOpen } = useFeatureContext();
  const tabs = manifest?.tabs ?? [];
  const hasTabs = tabs.length > 0;
  const hasInspector = !!manifest?.inspector;

  // Mobile view control. Default to "center" so users landing on any docs
  // route see content first, not the sidebar. Sidebar opens via ChevronLeft
  // in the mobile center header. Snap back to "center" on every navigation
  // so tapping a sidebar link always reveals the new page.
  const pathname = usePathname();
  // The catalog registers its manifest after hydration. Start at its final
  // width so a card cannot move between pointer down and pointer up.
  const catalog = pathname === "/slices";
  const wide = catalog || manifest?.wide;
  const [mobileView, setMobileView] = React.useState<"left" | "center">("center");
  React.useEffect(() => {
    setMobileView("center");
  }, [pathname]);

  // Mobile navigation is the SAME thumbnail drawer the dashboard-shell slice
  // ships — the docs list never renders as a full-screen sidebar on a phone.
  // Asking three-column for the "left" view opens the drawer instead.
  const [menuOpen, setMenuOpen] = React.useState(false);
  const docsNav = React.useMemo(() => sectionsToNav(buildSections()), []);
  const onMobileViewChange = React.useCallback((view: "left" | "center") => {
    if (view === "left") setMenuOpen(true);
    else setMobileView(view);
  }, []);

  const activeRender = hasTabs && activeTab
    ? tabs.find((t) => t.id === activeTab)?.render
    : null;

  const center = (
    <div className="flex h-full min-h-0 flex-col" data-catalog-center={catalog || undefined}>
      {catalog && (
        <div className="flex shrink-0 items-center gap-3 border-b bg-muted/30 px-2 py-2 md:hidden">
          <Button
            aria-label="Open docs menu"
            aria-expanded={menuOpen}
            aria-haspopup="dialog"
            variant="ghost" size="icon" className="size-9 touch-manipulation"
            onClick={() => setMenuOpen(true)}
          >
            <ChevronLeft className="size-5" />
          </Button>
          <span className="font-semibold">Main Content</span>
        </div>
      )}
      {hasTabs ? (
        <>
          {children}
          <FeatureBar />
          <div className="min-h-0 flex-1 overflow-hidden bg-background">
            {activeRender ? activeRender() : null}
          </div>
        </>
      ) : wide ? (
        <div className="w-full flex-1 overflow-auto px-4 py-6 sm:px-6 sm:py-8 lg:px-8">{children}</div>
      ) : (
        <div className="mx-auto w-full max-w-4xl flex-1 overflow-auto px-4 py-6 sm:px-6 sm:py-8 lg:px-8">{children}</div>
      )}
    </div>
  );

  const right = hasInspector ? (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b px-3 py-2">
        <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          {manifest!.inspector!.title ?? "Inspector"}
        </p>
      </div>
      <div className="flex-1 overflow-auto p-3">
        {manifest!.inspector!.render()}
      </div>
    </div>
  ) : undefined;

  return (
    <div className="h-[calc(100svh-3.5rem)] w-full">
      <MobileMenuDrawer
        groups={docsNav}
        open={menuOpen}
        onOpenChange={setMenuOpen}
        pathname={pathname ?? "/"}
        title="Docs"
      />
      {/* On phones, switching to the stacked tree after first paint remounts
          the entire catalog and loses an in-progress click and scroll position.
          Keep one center tree and use CSS for its side panels on this route. */}
      <ThreeColumnLayoutAdvanced
        key={catalog ? "catalog" : "docs"}
        stackAt={catalog ? 0 : undefined}
        collapseLeftAt={catalog ? 0 : undefined}
        left={<DocsSidebar />}
        center={center}
        right={right}
        leftLabel="Docs"
        rightLabel={manifest?.inspector?.title ?? "Inspector"}
        leftWidth={240}
        rightWidth={360}
        centerMinWidth={320}
        defaultLeftCollapsed={false}
        rightCollapsed={!rightOpen}
        onRightCollapsedChange={(collapsed) => setRightOpen(!collapsed)}
        mobileView={mobileView}
        onMobileViewChange={onMobileViewChange}
        showCollapseButtons
        resizable
        persistState
        storageKey="docs-shell-v1"
        tone="layout"
        className={catalog
          ? "h-full max-md:[&>:not(:has([data-catalog-center]))]:hidden"
          : "h-full"}
      />
    </div>
  );
}
