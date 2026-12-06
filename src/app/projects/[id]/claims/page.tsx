import { EmptyState } from "@/ui/empty-state";

/** Placeholder until Slice 7 builds this tab, so header links don't 404. */
export default function ClaimsPage() {
  return (
    <section className="rounded-[10px] border bg-card">
      <EmptyState title="Claims isn't built yet" description="This tab arrives in a later build step." />
    </section>
  );
}
