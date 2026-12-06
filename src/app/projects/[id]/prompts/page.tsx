import { EmptyState } from "@/ui/empty-state";

/** Placeholder until Slice 8 builds this tab, so header links don't 404. */
export default function PromptsPage() {
  return (
    <section className="rounded-[10px] border bg-card">
      <EmptyState title="Prompts isn't built yet" description="This tab arrives in a later build step." />
    </section>
  );
}
