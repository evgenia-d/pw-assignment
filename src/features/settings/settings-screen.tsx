"use client";
import { Plus, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { type SyntheticEvent, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { type SettingsResponse, type UpdateSettingsRequest, settingsResponseSchema, updateSettingsRequestSchema } from "@/contract/project";
import { requestJson } from "@/ui/api-client";
import { ErrorCard } from "@/ui/error-card";
import { Field } from "@/ui/field";
import { useFocusFirstInvalid } from "@/ui/use-focus-first-invalid";
import { useApi } from "@/ui/use-api";

interface CompetitorDraft {
  /** React key; stays the same while the row is edited. */
  key: string;
  id?: string;
  name: string;
  domain: string;
  otherNames: string;
}

interface Draft {
  name: string;
  websiteUrl: string;
  otherNames: string;
  competitors: CompetitorDraft[];
  evidenceUrls: string[];
  newUrl: string;
}

const splitNames = (text: string) =>
  text
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s !== "");

function toDraft(s: SettingsResponse): Draft {
  return {
    name: s.name,
    websiteUrl: s.websiteUrl,
    otherNames: s.otherNames.join(", "),
    competitors: s.competitors.map((c) => ({ key: c.id, id: c.id, name: c.name, domain: c.domain ?? "", otherNames: c.otherNames.join(", ") })),
    evidenceUrls: s.evidenceUrls,
    newUrl: "",
  };
}

function toRequest(d: Draft): UpdateSettingsRequest {
  return {
    name: d.name,
    websiteUrl: d.websiteUrl,
    otherNames: splitNames(d.otherNames),
    competitors: d.competitors.map((c) => ({ ...(c.id ? { id: c.id } : {}), name: c.name, domain: c.domain, otherNames: splitNames(c.otherNames) })),
    // A URL typed but not yet added still counts, so Save doesn't silently drop it.
    evidenceUrls: d.newUrl.trim() === "" ? d.evidenceUrls : [...d.evidenceUrls, d.newUrl.trim()],
  };
}

const SECTION = "flex flex-col gap-4 border-t border-muted px-5 py-5 first:border-t-0";

/**
 * Called before a row's Remove button unmounts its row: moves focus to the next row's Remove (else the
 * previous one, else `fallback`), so a keyboard user keeps their place instead of landing on <body>.
 */
function focusNeighbour(form: HTMLFormElement | null, selector: string, index: number, fallback: HTMLElement | null) {
  const buttons = form ? [...form.querySelectorAll<HTMLElement>(selector)] : [];
  (buttons[index + 1] ?? buttons[index - 1] ?? fallback)?.focus();
}

function SettingsForm({ initial, projectId }: { initial: SettingsResponse; projectId: string }) {
  const router = useRouter();
  const [draft, setDraft] = useState(() => toDraft(initial));
  /** The stored domain (hints and placeholders), updated from each save's response. */
  const [domain, setDomain] = useState(initial.domain);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | { error: string }>("idle");
  /** The competitor row just added: its Name input takes focus when it mounts. */
  const [addedKey, setAddedKey] = useState<string | null>(null);
  const { formRef, focusFirstInvalid } = useFocusFirstInvalid();
  const addCompetitorRef = useRef<HTMLButtonElement>(null);
  const newUrlRef = useRef<HTMLInputElement>(null);
  const update = (patch: Partial<Draft>) => {
    setDraft((d) => ({ ...d, ...patch }));
    setStatus("idle");
    // Errors are keyed by row index; any edit (or removed row) makes them stale. Submit re-validates.
    setErrors({});
  };
  const updateCompetitor = (key: string, patch: Partial<CompetitorDraft>) => {
    update({ competitors: draft.competitors.map((c) => (c.key === key ? { ...c, ...patch } : c)) });
  };

  const submit = (e: SyntheticEvent) => {
    e.preventDefault();
    const body = toRequest(draft);
    const parsed = updateSettingsRequestSchema.safeParse(body);
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) next[issue.path.map(String).join(".")] ??= issue.message;
      setErrors(next);
      setStatus("idle");
      focusFirstInvalid();
      return;
    }
    setErrors({});
    setStatus("saving");
    requestJson(`/api/projects/${projectId}`, settingsResponseSchema, { method: "PUT", body: JSON.stringify(body) })
      .then((saved) => {
        setDraft(toDraft(saved));
        setDomain(saved.domain);
        setStatus("saved");
        // The header's stale banner and names come from the server layout.
        router.refresh();
      })
      .catch((error: unknown) => {
        setStatus({ error: error instanceof Error ? error.message : "Couldn't save." });
      });
  };

  const newUrlIndex = draft.evidenceUrls.length;

  return (
    <form ref={formRef} onSubmit={submit} noValidate className="rounded-[10px] border bg-card">
      <section aria-labelledby="brand-h" className={SECTION}>
        <h3 id="brand-h" className="text-[15px] font-semibold">
          Brand
        </h3>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="brand-name" label="Name" error={errors.name}>
            {(control) => <Input {...control} value={draft.name} onChange={(e) => { update({ name: e.target.value }); }} />}
          </Field>
          <Field id="brand-website" label="Website" error={errors.websiteUrl}>
            {(control) => <Input {...control} value={draft.websiteUrl} onChange={(e) => { update({ websiteUrl: e.target.value }); }} />}
          </Field>
        </div>
        <Field
          id="brand-other"
          label="Other names (optional)"
          hint={`Comma-separated. The name and ${domain} always count as mentions; other names match exactly, case included.`}
          error={errors.otherNames ?? Object.entries(errors).find(([k]) => k.startsWith("otherNames."))?.[1]}
        >
          {(control) => <Input {...control} value={draft.otherNames} onChange={(e) => { update({ otherNames: e.target.value }); }} />}
        </Field>
      </section>

      <section aria-labelledby="comp-h" className={SECTION}>
        <div className="flex flex-col gap-1">
          <h3 id="comp-h" className="text-[15px] font-semibold">
            Competitors
          </h3>
          <p className="text-[13px] text-muted-foreground">Scanned for in the same answers. No extra model calls.</p>
        </div>
        {errors.competitors ? (
          <p id="competitors-error" className="text-xs text-outcome-conflicting">
            {errors.competitors}
          </p>
        ) : null}
        {draft.competitors.length === 0 ? <p className="text-[13px] text-muted-foreground">No competitors yet.</p> : null}
        <ul className="flex flex-col gap-3">
          {draft.competitors.map((c, i) => (
            <li key={c.key} className="grid items-start gap-3 sm:grid-cols-[1fr_1fr_1.4fr_auto]">
              <Field id={`c-${c.key}-name`} label="Name" error={errors[`competitors.${i}.name`]}>
                {(control) => (
                  // Only the row just added by "Add competitor" autofocuses, so the user can type its name at once.
                  <Input {...control} autoFocus={c.key === addedKey} value={c.name} onChange={(e) => { updateCompetitor(c.key, { name: e.target.value }); }} />
                )}
              </Field>
              <Field id={`c-${c.key}-domain`} label="Domain (optional)" error={errors[`competitors.${i}.domain`]}>
                {(control) => <Input {...control} value={c.domain} onChange={(e) => { updateCompetitor(c.key, { domain: e.target.value }); }} />}
              </Field>
              <Field id={`c-${c.key}-other`} label="Other names (optional)" error={errors[`competitors.${i}.otherNames`]}>
                {(control) => <Input {...control} value={c.otherNames} onChange={(e) => { updateCompetitor(c.key, { otherNames: e.target.value }); }} />}
              </Field>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="mt-[26px]"
                aria-label={`Remove ${c.name || "competitor"}`}
                title={`Remove ${c.name || "competitor"}`}
                data-competitor-remove=""
                onClick={() => {
                  focusNeighbour(formRef.current, "[data-competitor-remove]", i, addCompetitorRef.current);
                  update({ competitors: draft.competitors.filter((x) => x.key !== c.key) });
                }}
              >
                <X aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ul>
        <Button
          ref={addCompetitorRef}
          type="button"
          // A list-wide error (duplicate names) has no input of its own: this button carries it, so a failed
          // submit focuses it and a screen reader reads the error (see useFocusFirstInvalid).
          aria-describedby={errors.competitors ? "competitors-error" : undefined}
          data-invalid={errors.competitors ? "" : undefined}
          variant="outline"
          size="sm"
          className="self-start"
          onClick={() => {
            const key = crypto.randomUUID();
            setAddedKey(key);
            update({ competitors: [...draft.competitors, { key, name: "", domain: "", otherNames: "" }] });
          }}
        >
          <Plus aria-hidden="true" />
          Add competitor
        </Button>
      </section>

      <section aria-labelledby="pages-h" className={SECTION}>
        <div className="flex flex-col gap-1">
          <h3 id="pages-h" className="text-[15px] font-semibold">
            Pages to check
          </h3>
          <p className="text-[13px] text-muted-foreground">Pages on {domain} that every claim is checked against.</p>
        </div>
        <ul className="flex flex-col divide-y divide-muted">
          {draft.evidenceUrls.map((url, i) => (
            <li key={url} className="flex items-center gap-2 py-1.5 text-sm">
              <span className="min-w-0 flex-1 truncate font-mono text-[13px]">{url}</span>
              {errors[`evidenceUrls.${i}`] ? (
                <span id={`page-${i}-error`} className="text-xs text-outcome-conflicting">
                  {errors[`evidenceUrls.${i}`]}
                </span>
              ) : null}
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={`Remove ${url}`}
                title={`Remove ${url}`}
                // A listed page can turn invalid (e.g. the website changed): its Remove button is the fix,
                // so it carries the error and is where a failed submit puts focus (see useFocusFirstInvalid).
                aria-describedby={errors[`evidenceUrls.${i}`] ? `page-${i}-error` : undefined}
                data-invalid={errors[`evidenceUrls.${i}`] ? "" : undefined}
                data-page-remove=""
                onClick={() => {
                  focusNeighbour(formRef.current, "[data-page-remove]", i, newUrlRef.current);
                  update({ evidenceUrls: draft.evidenceUrls.filter((u) => u !== url) });
                }}
              >
                <X aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ul>
        <div className="flex items-start gap-2">
          <div className="flex-1">
            <Field id="new-url" label="Add a page" error={errors[`evidenceUrls.${newUrlIndex}`]}>
              {(control) => (
                <Input {...control} ref={newUrlRef} value={draft.newUrl} onChange={(e) => { update({ newUrl: e.target.value }); }} placeholder={`https://${domain}/pricing`} />
              )}
            </Field>
          </div>
          <Button
            type="button"
            variant="outline"
            className="mt-[26px]"
            disabled={draft.newUrl.trim() === "" || draft.evidenceUrls.includes(draft.newUrl.trim())}
            onClick={() => {
              // Check the page now (same schema as Save), so a bad URL never sits in the list.
              const key = `evidenceUrls.${newUrlIndex}`;
              const issue = updateSettingsRequestSchema.safeParse(toRequest(draft)).error?.issues.find((x) => x.path.map(String).join(".") === key);
              if (issue) {
                setErrors({ [key]: issue.message });
                focusFirstInvalid();
                return;
              }
              update({ evidenceUrls: [...draft.evidenceUrls, draft.newUrl.trim()], newUrl: "" });
              // The button disables once the input is empty; keep focus in the input for the next page.
              newUrlRef.current?.focus();
            }}
          >
            Add page
          </Button>
        </div>
      </section>

      <div className="flex items-center gap-3 border-t border-muted px-5 py-4">
        <Button type="submit" disabled={status === "saving"}>
          Save changes
        </Button>
        {status === "saved" ? <span role="status" className="text-sm text-outcome-confirmed">Saved. Run again to update results.</span> : null}
        {typeof status === "object" ? <span role="alert" className="text-sm text-outcome-conflicting">{status.error}</span> : null}
        {Object.keys(errors).length > 0 ? <span role="alert" className="text-sm text-outcome-conflicting">Fix the fields marked above.</span> : null}
      </div>
    </form>
  );
}

function SettingsBody({ projectId }: { projectId: string }) {
  const settings = useApi(`/api/projects/${projectId}`, settingsResponseSchema);
  if (settings.status === "loading") {
    return (
      <div aria-busy="true" aria-label="Loading settings" className="flex flex-col gap-3 rounded-[10px] border bg-card p-5">
        <Skeleton className="h-5 w-24" />
        <Skeleton className="h-9 w-full" />
        <Skeleton className="h-9 w-full" />
      </div>
    );
  }
  if (settings.status === "error") return <ErrorCard message={settings.message} onRetry={settings.retry} />;
  return <SettingsForm initial={settings.data} projectId={projectId} />;
}

/** No tab is active here, so the page names itself (the gear in the header shows as pressed). */
export function SettingsScreen({ projectId }: { projectId: string }) {
  return (
    <section aria-labelledby="settings-h" className="flex flex-col gap-3">
      <div className="flex flex-col gap-0.5">
        <h2 id="settings-h" className="text-lg font-semibold">
          Settings
        </h2>
        <p className="text-[13px] text-muted-foreground">Changes apply to the next run.</p>
      </div>
      <SettingsBody projectId={projectId} />
    </section>
  );
}
