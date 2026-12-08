"use client";
import { Check, Plus, Search } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { answerDetailSchema } from "@/contract/answer-detail";
import { type PromptRow, type PromptsResponse, promptsResponseSchema } from "@/contract/prompts";
import type { LiveCell, RunStatusResponse } from "@/contract/run";
import { SHOW_FILTERS } from "@/domain/problem-cells";
import { PROVIDERS, type Provider } from "@/domain/runs";
import { useProjectRun } from "@/features/project/run-context";
import { CellStatus, type CellView } from "@/ui/cell-status";
import { EmptyState } from "@/ui/empty-state";
import { ErrorCard } from "@/ui/error-card";
import { FilterChips } from "@/ui/filter-chips";
import { PROVIDER_LABELS } from "@/ui/labels";
import { PreviousRunNote } from "@/ui/previous-run-note";
import { RowMenu } from "@/ui/row-menu";
import { useApi } from "@/ui/use-api";
import { AnswerSheet, type SheetModel } from "./answer-sheet";
import { DeletePromptDialog, PromptFormDialog } from "./prompt-dialogs";
import { PROMPT_PARAMS, SHOW_LABELS, type TableSection, cellLabel, liveCellView, parsePromptFilters, shownCellView, tableSections } from "./table";

/** The Add prompt button (toolbar or empty state; one of them is on screen): focus lands there after deleting the last row. */
const ADD_PROMPT_ID = "add-prompt";
const menuId = (promptId: string) => `prompt-menu-${promptId}`;

/** The ⋯ button of the row shown after the deleted one (or before it, for the last row), in screen order. */
function neighbourMenu(promptId: string): string | null {
  const menus = [...document.querySelectorAll<HTMLElement>('[id^="prompt-menu-"]')];
  const at = menus.findIndex((m) => m.id === menuId(promptId));
  if (at === -1) return null;
  return (menus[at + 1] ?? menus[at - 1])?.id ?? null;
}

/**
 * After a delete the row's ⋯ (where the dialog returned focus) disappears with the refetch, dropping focus
 * to <body>. Once the row is gone, focus the neighbouring row's ⋯, or Add prompt when none is left.
 */
function useFocusAfterDelete(rowIds: readonly string[] | null): (promptId: string) => void {
  const pending = useRef<{ deleted: string; next: string | null } | null>(null);
  useEffect(() => {
    const p = pending.current;
    if (!p || rowIds === null || rowIds.includes(p.deleted)) return;
    pending.current = null;
    ((p.next ? document.getElementById(p.next) : null) ?? document.getElementById(ADD_PROMPT_ID))?.focus();
  });
  return (promptId) => {
    pending.current = { deleted: promptId, next: neighbourMenu(promptId) };
  };
}

type DialogState = { kind: "add" } | { kind: "edit"; prompt: { id: string; text: string } } | { kind: "delete"; promptId: string } | null;

/** Ticks every second while `on` (the "Asking · 12s" timers). */
function useTicker(on: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    const id = setInterval(() => {
      setNow(Date.now());
    }, 1_000);
    return () => {
      clearInterval(id);
    };
  }, [on]);
  return now;
}

function PromptsSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading prompts" className="flex flex-col gap-3 rounded-[10px] border bg-card p-4">
      {Array.from({ length: 8 }, (_, i) => (
        <Skeleton key={i} className="h-10 w-full" />
      ))}
    </div>
  );
}

function NotConfiguredLine({ providers }: { providers: readonly Provider[] }) {
  if (providers.length === 0) return null;
  const names = providers.map((p) => PROVIDER_LABELS[p]);
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names.at(-1) ?? ""}`;
  return (
    <p className="text-[13px] text-muted-foreground">
      {list} {providers.length === 1 ? "isn't" : "aren't"} set up (no API key), so {providers.length === 1 ? "it was" : "they were"} skipped.
    </p>
  );
}

interface Column {
  provider: Provider;
  modelId: string | null;
}

/** Live mode: the run in progress (Run now only; a Re-check reuses stored answers, so its cells wouldn't change). */
function liveRun(status: RunStatusResponse | null): RunStatusResponse | null {
  return status && status.run.trigger === "run" ? status : null;
}

export function PromptsScreen({ projectId }: { projectId: string }) {
  const { activeRunId, runStatus, resultsVersion, runNow, starting } = useProjectRun();
  const [localVersion, setLocalVersion] = useState(0);
  const data = useApi(`/api/projects/${projectId}/prompts`, promptsResponseSchema, `${String(resultsVersion)}:${String(localVersion)}`);
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const filters = parsePromptFilters(params);
  const [dialog, setDialog] = useState<DialogState>(null);
  // The search box is uncontrolled (typing must not wait for the URL); remount it when filters are cleared.
  const [searchKey, setSearchKey] = useState(0);
  const live = activeRunId ? liveRun(runStatus) : null;
  const now = useTicker(live !== null);
  const focusAfterDelete = useFocusAfterDelete(data.status === "ok" ? data.data.prompts.map((p) => p.id) : null);

  const setParam = (key: string, value: string | null) => {
    const q = new URLSearchParams(params);
    if (value === null || value === "") q.delete(key);
    else q.set(key, value);
    const qs = q.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };
  /** A prompt was added, edited or deleted: refetch the table and the server-rendered header (count, stale banner). */
  const changed = () => {
    setLocalVersion((v) => v + 1);
    router.refresh();
  };
  const deleted = (promptId: string) => {
    focusAfterDelete(promptId);
    changed();
  };

  if (data.status === "loading") return <PromptsSkeleton />;
  if (data.status === "error") return <ErrorCard message={data.message} onRetry={data.retry} />;
  const body: PromptsResponse = data.data;

  const liveByPrompt = new Map<string, LiveCell[]>();
  for (const c of live?.cells ?? []) liveByPrompt.set(c.promptId, [...(liveByPrompt.get(c.promptId) ?? []), c]);
  const columns: Column[] = live
    ? PROVIDERS.flatMap((provider) => {
        const cell = live.cells.find((c) => c.provider === provider);
        return cell ? [{ provider, modelId: cell.modelId }] : [];
      })
    : body.providers;
  const viewOf = (row: PromptRow, provider: Provider): CellView =>
    live ? liveCellView(liveByPrompt.get(row.id)?.find((c) => c.provider === provider)) : shownCellView(row.cells.find((c) => c.provider === provider));

  const { sections, chips } = tableSections(body.prompts, live ? { ...filters, show: "all" } : filters);
  // While a run is live: prompt order, no grouping (problem counts would mix two runs).
  const liveRows = sections.flatMap((s) => s.rows).sort((a, b) => a.position - b.position);
  const shownSections: TableSection[] = live ? (liveRows.length > 0 ? [{ label: "", rows: liveRows }] : []) : sections;

  const openAnswer = (answerId: string) => {
    setParam(PROMPT_PARAMS.answer, answerId);
  };
  const openRow = filters.answer ? body.prompts.find((p) => columns.some((c) => answerIdOf(viewOf(p, c.provider)) === filters.answer)) : undefined;
  const sheetModels: SheetModel[] = openRow ? columns.map((c) => ({ provider: c.provider, answerId: answerIdOf(viewOf(openRow, c.provider)) })) : [];
  const currentModel = sheetModels.find((m) => m.answerId === filters.answer)?.provider ?? null;
  const liveStatusOfOpen = live?.cells.find((c) => c.answerId === filters.answer)?.status ?? "";

  if (body.prompts.length === 0) {
    return (
      <>
        <section className="rounded-[10px] border bg-card">
          <EmptyState
            title="Add the questions a buyer would ask"
            description="Each prompt is asked to every configured model on Run now."
            action={
              <Button
                id={ADD_PROMPT_ID}
                onClick={() => {
                  setDialog({ kind: "add" });
                }}
              >
                <Plus aria-hidden="true" />
                Add prompt
              </Button>
            }
          />
        </section>
        <Dialogs projectId={projectId} dialog={dialog} setDialog={setDialog} changed={changed} deleted={deleted} />
      </>
    );
  }

  return (
    <>
      {/* Only a Re-check keeps the old cells here (a Run now shows live ones; before its first poll, nothing yet). */}
      {activeRunId && runStatus?.run.trigger === "recheck" && body.run ? <PreviousRunNote projectId={projectId} run={body.run} recheck progressLink={false} /> : null}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <label className="relative">
            <span className="sr-only">Search prompts</span>
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input
              key={searchKey}
              type="search"
              placeholder="Search prompts"
              defaultValue={filters.q}
              onChange={(e) => {
                setParam(PROMPT_PARAMS.q, e.target.value);
              }}
              className="h-8 w-[220px] pl-8 text-[13px]"
            />
          </label>
          {live ? null : (
            <FilterChips
              label="Show"
              chips={SHOW_FILTERS.map((s) => ({ id: s, label: SHOW_LABELS[s], count: chips[s], pressed: filters.show === s }))}
              onToggle={(id) => {
                setParam(PROMPT_PARAMS.show, id === "all" || id === filters.show ? null : id);
              }}
            />
          )}
        </div>
        <Button
          id={ADD_PROMPT_ID}
          variant="outline"
          size="sm"
          onClick={() => {
            setDialog({ kind: "add" });
          }}
        >
          <Plus aria-hidden="true" />
          Add prompt
        </Button>
      </div>
      <NotConfiguredLine providers={body.notConfigured} />

      <section aria-label="Prompts and answers" className="overflow-hidden rounded-[10px] border bg-card">
        {!body.run && !live ? (
          <div className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3 text-[13px] text-foreground/80">
            <span>No runs yet. Run your prompts to see each model&apos;s answer.</span>
            {activeRunId ? null : (
              <Button size="sm" onClick={runNow} disabled={starting}>
                Run now
              </Button>
            )}
          </div>
        ) : null}
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] border-collapse text-left">
            <caption className="sr-only">Answers by prompt and model{live ? ", run in progress" : ""}</caption>
            <thead>
              <tr className="border-b text-[12.5px] text-foreground/70">
                <th scope="col" className="px-4 py-2.5 font-normal">
                  Prompt
                </th>
                {columns.map((c) => (
                  <th key={c.provider} scope="col" className="w-[17%] px-3 py-2.5 font-normal">
                    {PROVIDER_LABELS[c.provider]}
                    {c.modelId ? <span className="block font-mono text-[11px] text-muted-foreground">{c.modelId}</span> : null}
                  </th>
                ))}
                <th scope="col" className="w-11">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            {shownSections.length === 0 ? (
              <tbody>
                <tr>
                  <td colSpan={columns.length + 2}>
                    <EmptyState
                      title="No prompts match"
                      action={
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setSearchKey((k) => k + 1);
                            router.replace(pathname, { scroll: false });
                          }}
                        >
                          Clear filters
                        </Button>
                      }
                    />
                  </td>
                </tr>
              </tbody>
            ) : (
              shownSections.map((section) => (
                <tbody key={section.label || "all"}>
                  {section.label ? (
                    <tr className="border-b bg-background">
                      <th scope="rowgroup" colSpan={columns.length + 2} className="px-4 py-2 text-[12.5px] font-medium text-foreground/80">
                        {section.label} <span className="font-normal text-muted-foreground">· {section.rows.length}</span>
                      </th>
                    </tr>
                  ) : null}
                  {section.rows.map((row) => (
                    <tr key={row.id} className="border-b border-muted last:border-b-0">
                      <th scope="row" className="px-4 py-2.5 align-middle font-normal">
                        <span className="block text-[13.5px] font-medium leading-5">{row.text}</span>
                        {row.namesBrand ? null : <span className="text-[12px] text-muted-foreground">Doesn&apos;t name {body.brand.name}</span>}
                      </th>
                      {columns.map((c) => {
                        const view = viewOf(row, c.provider);
                        const answerId = answerIdOf(view);
                        return (
                          <td key={c.provider} className="p-0 align-middle">
                            <div className="flex h-full">
                              <CellStatus
                                view={view}
                                now={now}
                                label={`${row.text}. ${cellLabel(view, PROVIDER_LABELS[c.provider], now)}`}
                                selected={answerId !== null && answerId === filters.answer}
                                onOpen={
                                  answerId
                                    ? () => {
                                        openAnswer(answerId);
                                      }
                                    : null
                                }
                              />
                            </div>
                          </td>
                        );
                      })}
                      <td className="px-1 text-center align-middle">
                        <RowMenu
                          buttonId={menuId(row.id)}
                          label={`Edit or delete prompt: ${row.text}`}
                          items={[
                            {
                              label: "Edit",
                              onSelect: () => {
                                setDialog({ kind: "edit", prompt: { id: row.id, text: row.text } });
                              },
                            },
                            {
                              label: "Delete",
                              destructive: true,
                              onSelect: () => {
                                setDialog({ kind: "delete", promptId: row.id });
                              },
                            },
                          ]}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              ))
            )}
          </table>
        </div>
        {body.run || live ? (
          <p className="flex flex-wrap gap-x-4 gap-y-1 border-t px-4 py-2.5 text-[12px] text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <Check className="size-3.5 text-muted-foreground/70" aria-hidden="true" />
              {live ? "Answered" : `Mentions ${body.brand.name}, no conflicting claims`}
            </span>
            {!live && body.prompts.some((p) => p.cells.some((c) => shownCellView(c).kind === "unknown")) ? (
              <span>— Mention unknown until the next run ({body.brand.name}&apos;s names changed)</span>
            ) : null}
            <span>{live ? "Answers can be opened as they arrive. Mentions and claims appear on this table when the run finishes." : "Click any answer to read it"}</span>
          </p>
        ) : null}
      </section>

      {filters.answer ? (
        <AnswerLoader
          answerId={filters.answer}
          refreshKey={`${String(resultsVersion)}:${liveStatusOfOpen}`}
          models={sheetModels}
          current={currentModel}
          onSwitch={openAnswer}
          onClose={() => {
            // The dialog returns focus to the cell it was opened from; after a model switch, move it to the cell of the answer shown.
            const shown = filters.answer;
            setParam(PROMPT_PARAMS.answer, null);
            if (shown) document.querySelector<HTMLElement>(`[data-answer-id="${CSS.escape(shown)}"]`)?.focus();
          }}
        />
      ) : null}
      <Dialogs projectId={projectId} dialog={dialog} setDialog={setDialog} changed={changed} deleted={deleted} />
    </>
  );
}

function answerIdOf(view: CellView): string | null {
  return view.kind === "not_run" ? null : view.answerId;
}

/**
 * Loads the open answer (mounted only while the overlay is open); refetches when the model switcher changes
 * the answer or its live cell moves on. Not keyed by answer: the dialog stays open across a model switch,
 * so focus stays on the switcher and Escape still returns it to the cell that opened the sheet.
 */
function AnswerLoader({ answerId, refreshKey, models, current, onSwitch, onClose }: { answerId: string; refreshKey: string; models: SheetModel[]; current: Provider | null; onSwitch: (id: string) => void; onClose: () => void }) {
  const state = useApi(`/api/answers/${answerId}`, answerDetailSchema, refreshKey);
  const provider = current ?? (state.status === "ok" ? state.data.provider : null);
  // Opened from an old link whose answer isn't in the table: switch between nothing, show this model only.
  const shownModels = models.length > 0 ? models : provider ? [{ provider, answerId }] : [];
  return <AnswerSheet state={state} models={shownModels} current={provider ?? "anthropic"} onSwitch={onSwitch} onClose={onClose} />;
}

function Dialogs({ projectId, dialog, setDialog, changed, deleted }: { projectId: string; dialog: DialogState; setDialog: (d: DialogState) => void; changed: () => void; deleted: (promptId: string) => void }) {
  const close = () => {
    setDialog(null);
  };
  if (!dialog) return null;
  if (dialog.kind === "delete")
    return (
      <DeletePromptDialog
        key={dialog.promptId}
        promptId={dialog.promptId}
        onDeleted={() => {
          deleted(dialog.promptId);
        }}
        onClose={close}
      />
    );
  return <PromptFormDialog key={dialog.kind === "edit" ? dialog.prompt.id : "add"} projectId={projectId} prompt={dialog.kind === "edit" ? dialog.prompt : null} onSaved={changed} onClose={close} />;
}
