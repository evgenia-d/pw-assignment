/** "Worth a look" on the Overview Accuracy card: one linked sentence per kind of problem (SPEC UI "Overview"). */
import type { GroupStatus } from "@/domain/claim-view";
import type { WorthALook } from "@/domain/worth-a-look";
import { plural } from "@/ui/format";
import { claimsHref, promptsHref } from "@/ui/links";

/** A sentence as text runs, some of them links. */
export type LinePart = string | { text: string; href: string };

export interface LookLine {
  /** Which icon and color the line gets; "needs_update_none" is the quiet all-clear line. */
  kind: Exclude<GroupStatus, "confirmed"> | "needs_update" | "needs_update_none";
  parts: LinePart[];
}

const facts = (n: number) => plural(n, "fact");

/** `checkedMentions` = 0 means nothing was judged: then there is no all-clear line about conflicts. */
export function worthALookLines(look: WorthALook, projectId: string, domain: string, checkedMentions: number): LookLine[] {
  const lines: LookLine[] = [];
  const c = look.conflicting;
  if (c.facts > 0) {
    // A third-party page decides only when the own site is silent; then "contradict <domain>" would be false.
    const against = c.allDecidedByOwnSite ? domain : "a checked page";
    lines.push({
      kind: "conflicting",
      parts: [
        { text: `${facts(c.facts)} ${c.facts === 1 ? "contradicts" : "contradict"} ${against}`, href: claimsHref(projectId, { outcome: "conflicting" }) },
        `, repeated in ${plural(c.answers, "answer")} to `,
        { text: plural(c.prompts, "prompt"), href: promptsHref(projectId, "conflicting") },
        ".",
      ],
    });
  } else if (checkedMentions > 0) {
    // True in every case with no Conflicting fact: an own page against a claim always makes it Conflicting
    // (third-party pages that disagree among themselves make it Inconclusive, so "a checked page" would be false).
    lines.push({ kind: "conflicting", parts: [`No fact contradicts ${domain}.`] });
  }

  const i = look.inconclusive;
  if (i.facts > 0) {
    lines.push({
      kind: "inconclusive",
      parts: [
        { text: `${facts(i.facts)} ${i.facts === 1 ? "isn't" : "aren't"} settled by any checked page`, href: claimsHref(projectId, { outcome: "inconclusive" }) },
        `, from ${plural(i.answers, "answer")}.`,
      ],
    });
  }

  if (look.needsUpdate > 0) {
    lines.push({
      kind: "needs_update",
      parts: [{ text: `Needs update: ${look.needsUpdate}`, href: claimsHref(projectId, { needsUpdate: true }) }, `. ${domain} pages disagree on ${facts(look.needsUpdate)}.`],
    });
  } else {
    lines.push({ kind: "needs_update_none", parts: [`Needs update: none. No two ${domain} pages disagree.`] });
  }

  if (look.couldntCheck > 0) {
    lines.push({
      kind: "check_failed",
      parts: [{ text: `${facts(look.couldntCheck)} couldn't be checked`, href: claimsHref(projectId, { outcome: "check_failed" }) }, ", so the score leaves them out."],
    });
  }
  return lines;
}

/** The sentence as plain text (tests and aria-labels). */
export function lineText(line: LookLine): string {
  return line.parts.map((p) => (typeof p === "string" ? p : p.text)).join("");
}
