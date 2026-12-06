"use client";
import { type SyntheticEvent, useState } from "react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { deletePromptResponseSchema, promptImpactSchema, promptRequestSchema, promptSchema } from "@/contract/prompts";
import { ApiError, requestJson } from "@/ui/api-client";
import { ErrorCard } from "@/ui/error-card";
import { Field } from "@/ui/field";
import { plural } from "@/ui/format";
import { ModalDialog } from "@/ui/modal-dialog";
import { useApi } from "@/ui/use-api";
import { useFocusFirstInvalid } from "@/ui/use-focus-first-invalid";

/** Add a prompt (no `prompt`) or edit one in place. Validates as the server does; a duplicate shows inline. */
export function PromptFormDialog({ projectId, prompt, onSaved, onClose }: { projectId: string; prompt: { id: string; text: string } | null; onSaved: () => void; onClose: () => void }) {
  const [text, setText] = useState(prompt?.text ?? "");
  const [error, setError] = useState<string | undefined>();
  const [saving, setSaving] = useState(false);
  const { formRef, focusFirstInvalid } = useFocusFirstInvalid();
  const title = prompt ? "Edit prompt" : "Add prompt";

  return (
    <ModalDialog labelledBy="prompt-form-title" onClose={onClose}>
      {(close) => {
        const submit = (e: SyntheticEvent<HTMLFormElement>) => {
          e.preventDefault();
          const parsed = promptRequestSchema.safeParse({ text });
          if (!parsed.success) {
            setError(parsed.error.issues[0]?.message ?? "Check the prompt.");
            focusFirstInvalid();
            return;
          }
          setSaving(true);
          setError(undefined);
          const request = prompt
            ? requestJson(`/api/prompts/${prompt.id}`, promptSchema, { method: "PATCH", body: JSON.stringify(parsed.data) })
            : requestJson(`/api/projects/${projectId}/prompts`, promptSchema, { method: "POST", body: JSON.stringify(parsed.data) });
          request
            .then(() => {
              onSaved();
              close();
            })
            .catch((err: unknown) => {
              setError(err instanceof ApiError ? err.message : "Couldn't save the prompt. Try again.");
              focusFirstInvalid();
            })
            .finally(() => {
              setSaving(false);
            });
        };
        return (
          <form ref={formRef} onSubmit={submit} noValidate className="flex flex-col gap-4 p-5">
            <h2 id="prompt-form-title" className="text-[15px] font-semibold">
              {title}
            </h2>
            <Field id="prompt-text" label="Prompt" hint={prompt ? "Past answers keep the prompt as it was asked." : "A question a buyer would ask an AI assistant, 10–500 characters."} error={error}>
              {(control) => (
                <Textarea
                  {...control}
                  value={text}
                  rows={3}
                  maxLength={600}
                  onChange={(e) => {
                    setText(e.target.value);
                  }}
                />
              )}
            </Field>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={close}>
                Cancel
              </Button>
              <Button type="submit" disabled={saving}>
                {prompt ? "Save" : "Add prompt"}
              </Button>
            </div>
          </form>
        );
      }}
    </ModalDialog>
  );
}

/** Confirms a delete with what it removes ("Deletes 3 answers and 6 claim mentions."). */
export function DeletePromptDialog({ promptId, onDeleted, onClose }: { promptId: string; onDeleted: () => void; onClose: () => void }) {
  const impact = useApi(`/api/prompts/${promptId}`, promptImpactSchema);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  return (
    <ModalDialog labelledBy="delete-prompt-title" onClose={onClose}>
      {(close) => (
        <div className="flex flex-col gap-4 p-5">
          <h2 id="delete-prompt-title" className="text-[15px] font-semibold">
            Delete prompt?
          </h2>
          {impact.status === "loading" ? (
            <Skeleton className="h-10 w-full" aria-label="Loading" />
          ) : impact.status === "error" ? (
            <ErrorCard message={impact.message} onRetry={impact.retry} />
          ) : (
            <>
              <p className="text-sm text-foreground/85">&ldquo;{impact.data.text}&rdquo;</p>
              <p className="text-sm text-muted-foreground">
                {impact.data.answers === 0
                  ? "It hasn't been run yet, so nothing else is deleted."
                  : `Deletes ${plural(impact.data.answers, "answer")} and ${plural(impact.data.claimMentions, "claim mention")}.`}
              </p>
            </>
          )}
          {error ? (
            <p role="alert" className="text-sm text-outcome-conflicting">
              {error}
            </p>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={close}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={deleting || impact.status !== "ok"}
              onClick={() => {
                setDeleting(true);
                setError(null);
                requestJson(`/api/prompts/${promptId}`, deletePromptResponseSchema, { method: "DELETE" })
                  .then(() => {
                    onDeleted();
                    close();
                  })
                  .catch((err: unknown) => {
                    setError(err instanceof ApiError ? err.message : "Couldn't delete the prompt. Try again.");
                  })
                  .finally(() => {
                    setDeleting(false);
                  });
              }}
            >
              Delete
            </Button>
          </div>
        </div>
      )}
    </ModalDialog>
  );
}
