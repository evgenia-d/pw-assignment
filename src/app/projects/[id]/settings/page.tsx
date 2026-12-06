import { SettingsScreen } from "@/features/settings/settings-screen";

export default async function SettingsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <SettingsScreen projectId={id} />;
}
