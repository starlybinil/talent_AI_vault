import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { pageWindow } from "@/lib/pagination";
import { cn } from "@/lib/utils";

/** Server-rendered pager. `hrefFor` builds the link for a page, keeping the current filters. */
export function Pagination({ page, totalPages, hrefFor }: { page: number; totalPages: number; hrefFor: (page: number) => string }) {
  if (totalPages <= 1) return null;
  const item = "flex h-9 min-w-9 items-center justify-center rounded-full px-3 text-sm font-bold";
  return (
    <nav aria-label="Pagination" className="mt-6 flex flex-wrap items-center justify-center gap-1">
      {page > 1 ? (
        <Link href={hrefFor(page - 1)} className={cn(item, "text-ink/70 hover:bg-ink/5")} rel="prev">
          <ChevronLeft className="h-4 w-4" /> Previous
        </Link>
      ) : (
        <span className={cn(item, "text-ink/30")} aria-disabled="true">
          <ChevronLeft className="h-4 w-4" /> Previous
        </span>
      )}
      {pageWindow(page, totalPages).map((p, i) =>
        p === null ? (
          <span key={`gap-${i}`} className="px-1 text-ink/40">
            …
          </span>
        ) : (
          <Link
            key={p}
            href={hrefFor(p)}
            aria-current={p === page ? "page" : undefined}
            className={cn(item, p === page ? "bg-ink text-white" : "text-ink/70 hover:bg-ink/5")}
          >
            {p}
          </Link>
        ),
      )}
      {page < totalPages ? (
        <Link href={hrefFor(page + 1)} className={cn(item, "text-ink/70 hover:bg-ink/5")} rel="next">
          Next <ChevronRight className="h-4 w-4" />
        </Link>
      ) : (
        <span className={cn(item, "text-ink/30")} aria-disabled="true">
          Next <ChevronRight className="h-4 w-4" />
        </span>
      )}
    </nav>
  );
}
