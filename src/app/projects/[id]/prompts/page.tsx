import { Suspense } from "react";
import { PromptsScreen } from "@/features/prompts/prompts-screen";

export default async function PromptsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // useSearchParams (filters, search and the open answer) needs a Suspense boundary.
  return (
    <Suspense>
      <PromptsScreen projectId={id} />
    </Suspense>
  );
}
