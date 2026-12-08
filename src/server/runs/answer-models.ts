import "server-only";
import { PROVIDERS, type Provider } from "@/domain/runs";

/** The models that answered in a run, in provider order: the table columns and model filters of every tab. */
export function answerModels(rows: readonly { provider: Provider; modelId: string }[]): { provider: Provider; modelId: string }[] {
  return PROVIDERS.flatMap((provider) => {
    const row = rows.find((a) => a.provider === provider);
    return row ? [{ provider, modelId: row.modelId }] : [];
  });
}
