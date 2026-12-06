import { Suspense } from "react";
import { OverviewScreen } from "@/features/overview/overview-screen";

export default async function OverviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // useSearchParams (the toggle) needs a Suspense boundary.
  return (
    <Suspense>
      <OverviewScreen projectId={id} />
    </Suspense>
  );
}
