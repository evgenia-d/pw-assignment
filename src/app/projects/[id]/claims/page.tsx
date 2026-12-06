import { Suspense } from "react";
import { ClaimsScreen } from "@/features/claims/claims-screen";

export default async function ClaimsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // useSearchParams (filters and selection) needs a Suspense boundary.
  return (
    <Suspense>
      <ClaimsScreen projectId={id} />
    </Suspense>
  );
}
