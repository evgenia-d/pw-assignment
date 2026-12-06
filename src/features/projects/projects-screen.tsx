"use client";
import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type SyntheticEvent, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { type CreateProjectRequest, createProjectRequestSchema, createProjectResponseSchema, projectListResponseSchema } from "@/contract/project";
import { requestJson } from "@/ui/api-client";
import { EmptyState } from "@/ui/empty-state";
import { ErrorCard } from "@/ui/error-card";
import { timeAgo } from "@/ui/format";
import { useApi } from "@/ui/use-api";
import { Field } from "@/ui/field";
import { useFocusFirstInvalid } from "@/ui/use-focus-first-invalid";

/** "Jira" or "Jira, atlassian.com" per line. */
function parseCompetitors(text: string): NonNullable<CreateProjectRequest["competitors"]> {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "")
    .map((line) => {
      const comma = line.indexOf(",");
      return comma === -1 ? { name: line } : { name: line.slice(0, comma), domain: line.slice(comma + 1) };
    });
}

type Errors = Partial<Record<"name" | "websiteUrl" | "competitors" | "form", string>>;

function CreateProjectForm() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [website, setWebsite] = useState("");
  const [competitors, setCompetitors] = useState("");
  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState(false);
  const { formRef, focusFirstInvalid } = useFocusFirstInvalid();

  const submit = (e: SyntheticEvent) => {
    e.preventDefault();
    const body: CreateProjectRequest = { name, websiteUrl: website, competitors: parseCompetitors(competitors) };
    const parsed = createProjectRequestSchema.safeParse(body);
    if (!parsed.success) {
      const next: Errors = {};
      for (const issue of parsed.error.issues) {
        const [field, line] = issue.path;
        if (field === "competitors") next.competitors ??= typeof line === "number" ? `Line ${line + 1}: ${issue.message}` : issue.message;
        else if (field === "name" || field === "websiteUrl") next[field] ??= issue.message;
      }
      setErrors(next);
      focusFirstInvalid();
      return;
    }
    setErrors({});
    setSaving(true);
    requestJson("/api/projects", createProjectResponseSchema, { method: "POST", body: JSON.stringify(body) })
      .then(({ id }) => {
        router.push(`/projects/${id}`);
      })
      .catch((error: unknown) => {
        setErrors({ form: error instanceof Error ? error.message : "Couldn't create the project." });
        setSaving(false);
      });
  };

  return (
    <form ref={formRef} onSubmit={submit} noValidate className="flex flex-col gap-4 rounded-[10px] border bg-card p-5">
      <h2 className="text-[15px] font-semibold">New project</h2>
      <Field id="name" label="Brand name" error={errors.name}>
        {(control) => <Input {...control} value={name} onChange={(e) => { setName(e.target.value); }} placeholder="Linear" />}
      </Field>
      <Field id="website" label="Website" hint="We add https:// and keep only the site address." error={errors.websiteUrl}>
        {(control) => <Input {...control} value={website} onChange={(e) => { setWebsite(e.target.value); }} placeholder="linear.app" />}
      </Field>
      <Field id="competitors" label="Competitors (optional)" hint="One per line: a name, or a name and its domain, e.g. “Notion, notion.com”." error={errors.competitors}>
        {(control) => <Textarea {...control} rows={4} value={competitors} onChange={(e) => { setCompetitors(e.target.value); }} />}
      </Field>
      {errors.form ? <p role="alert" className="text-sm text-outcome-conflicting">{errors.form}</p> : null}
      <Button type="submit" disabled={saving} className="self-start">
        Create project
      </Button>
    </form>
  );
}

function ProjectList() {
  const list = useApi("/api/projects", projectListResponseSchema);
  if (list.status === "loading") {
    return (
      <div aria-busy="true" aria-label="Loading projects" className="flex flex-col gap-2">
        <Skeleton className="h-14 w-full" />
        <Skeleton className="h-14 w-full" />
      </div>
    );
  }
  if (list.status === "error") return <ErrorCard message={list.message} onRetry={list.retry} />;
  if (list.data.projects.length === 0) {
    return (
      <div className="rounded-[10px] border bg-card">
        <EmptyState title="No projects yet" description="Create one for the brand you want to track." />
      </div>
    );
  }
  const now = Date.now();
  return (
    <ul className="divide-y rounded-[10px] border bg-card">
      {list.data.projects.map((p) => (
        <li key={p.id}>
          <Link href={`/projects/${p.id}`} className="flex items-center gap-3 px-5 py-4 hover:bg-muted/60">
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="font-medium">
                {p.name} <span className="font-normal text-muted-foreground">· {p.domain}</span>
              </span>
              <span className="text-[13px] text-muted-foreground">{p.lastRunAt ? `Last run ${timeAgo(p.lastRunAt, now)}` : "No runs yet"}</span>
            </span>
            <ChevronRight className="size-4 text-muted-foreground" aria-hidden="true" />
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function ProjectsScreen() {
  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-6 px-6 py-10">
      <div className="flex items-center gap-2">
        <span aria-hidden="true" className="inline-block size-4 rounded bg-primary" />
        <h1 className="text-lg font-semibold">Mini Promptwatch</h1>
      </div>
      <section aria-labelledby="projects-h" className="flex flex-col gap-3">
        <h2 id="projects-h" className="text-sm font-medium text-muted-foreground">
          Projects
        </h2>
        <ProjectList />
      </section>
      <CreateProjectForm />
    </main>
  );
}
