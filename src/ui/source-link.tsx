import { ExternalLink } from "lucide-react";
import { pageLink, textFragmentUrl } from "@/domain/text-fragment";
import { cn } from "@/lib/utils";
import { pageLabel } from "./format";

/**
 * A checked page as a live link, scrolled to `quote` with a text fragment when one is given. A page with
 * no http(s) URL is shown as text, never linked.
 */
export function SourceLink({ page, quote, label, className }: { page: { url: string; finalUrl: string | null }; quote?: string; label?: string; className?: string }) {
  const href = pageLink(page);
  const text = label ?? pageLabel(href ?? page.url);
  if (!href) return <span className={cn("break-all", className)}>{text}</span>;
  return (
    <a
      href={quote === undefined ? href : (textFragmentUrl(href, quote) ?? href)}
      target="_blank"
      rel="noopener noreferrer nofollow"
      className={cn("inline-flex min-w-0 items-center gap-1 font-medium underline decoration-border underline-offset-[3px] hover:decoration-foreground", className)}
    >
      <span className="truncate">{text}</span>
      <ExternalLink className="size-3 shrink-0" aria-hidden="true" />
      <span className="sr-only">(opens in a new tab)</span>
    </a>
  );
}
