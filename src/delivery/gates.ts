import { randomUUID } from "node:crypto";
import { userInfo } from "node:os";
import { CommandError, id } from "../contract.ts";
import { hash } from "../digest.ts";
import type { PlannedStage } from "../factory/blueprint.ts";
import { gateComparison } from "../factory/route-validation.ts";
import { canonical } from "../factory/profile.ts";
import type { Manifest } from "../factory/resolve.ts";
import { showFactory } from "../factory/revisions.ts";
import { predict } from "../quality/events.ts";
import { readObject } from "../storage/artifacts.ts";
import { withReceipt } from "../storage/receipts.ts";
import type { Store } from "../storage/store.ts";
import { follow } from "./blueprint.ts";
import { requireState } from "./git.ts";
import { load, openGate, save, type Run } from "./records.ts";
import { current } from "./transitions.ts";

export type Question = {
  gateId: string;
  revision: string;
  attempt: number;
  stage: string;
  parent?: string;
  candidate?: string;
  visit: number;
  name: string;
  index: number;
  total: number;
  choices?: string[];
  prompt: string;
  outputs: string;
  when?: string;
  evidenceDigest: string;
};
export type Response = Question & {
  at: string;
  actor?: string;
  answer?: string;
  feedback?: string;
  reason?: string;
};
type Blueprint = Manifest["blueprint"];

function evidence(r: Run) {
  return hash(
    canonical({
      project: r.projectId,
      run: r.runId,
      revision: r.revision,
      attempt: r.attempt,
      candidate: r.candidate?.digest,
      entry: r.entry,
      objects: r.evidence,
      answers: r.answers,
    }),
  );
}

export function comparison(condition: string, answers: Response[]) {
  const ref = gateComparison(condition);
  if (!ref) return;
  return answers.findLast((a) => a.name === ref.name)?.answer === ref.value;
}
export function visitAnswers(r: Run, stage: string, visit: number) {
  return (r.answers ?? []).filter(
    (a) => a.stage === stage && a.visit === visit && a.attempt === r.attempt,
  );
}

export function nextGate(
  b: Blueprint,
  r: Run,
  item: PlannedStage,
  index = 0,
  visit = r.version,
  assessment?: { matches: boolean[]; reason: string },
) {
  const order = item.gateOrder ?? [];
  delete r.pendingGate;
  delete r.routing;
  r.state = "running";
  for (; index < order.length; index++) {
    const name = order[index]!,
      spec = item.gates![name]!;
    const q: Question = {
      ...spec,
      name,
      index,
      total: order.length,
      stage: item.name,
      ...(item.parent ? { parent: item.parent } : {}),
      visit,
      ...(r.candidate ? { candidate: r.candidate.digest } : {}),
      attempt: r.attempt,
      revision: r.revision,
      gateId: randomUUID(),
      evidenceDigest: evidence(r),
    };
    if (spec.when) {
      const match = assessment
        ? assessment.matches[0]
        : comparison(spec.when, visitAnswers(r, item.name, visit));
      if (match === undefined) {
        r.pendingGate = q;
        r.routing = { from: item.name, entry: false, condition: spec.when };
        r.stage = "route";
        return;
      }
      if (!match) {
        (r.answers ??= []).push({
          ...q,
          at: new Date().toISOString(),
          reason: assessment?.reason ?? "Condition did not match.",
        });
        assessment = undefined;
        continue;
      }
    }
    if (Array.isArray(item.to)) {
      const choices = item.to
        .map((e) => gateComparison(e.when))
        .filter((ref) => ref?.name === name)
        .map((ref) => ref!.value);
      if (choices.length && choices.length === item.to.length)
        q.choices = [...new Set(choices)];
    }
    r.pendingGate = q;
    r.state = "await_gate";
    return;
  }
  if (r.entry) {
    r.state = "reported";
    r.summary = r.reports!.at(-1)!.summary;
    r.stage = "analysis";
    return;
  }
  if (item.gates?.disposition) {
    requireState(
      r.review && r.check && r.candidate,
      "Complete independent review before disposition.",
    );
    r.stage = "review";
    openGate(r);
    return;
  }
  const edges = item.to;
  if (Array.isArray(edges)) {
    const answers = visitAnswers(r, item.name, visit);
    const matches = edges.map((e) => comparison(e.when, answers));
    if (matches.every((m): m is boolean => m !== undefined))
      return follow(b, r, item.name, edges, false, {
        matches,
        ownerChoice: answers.some((a) => a.choices && a.answer),
        reason: "Compared the recorded gate answers.",
      });
  }
  follow(b, r, item.name, edges);
  if (r.routing) Object.assign(r.routing, { visit });
}

export function answerGate(store: Store, data: Record<string, unknown>) {
  return withReceipt(
    store,
    data,
    [
      "runId",
      "expectedVersion",
      "gate",
      "answer",
      ...(Object.hasOwn(data, "feedback") ? ["feedback"] : []),
    ],
    () => {
      const runId = id(data.runId),
        r = load(store, runId),
        q = r.pendingGate;
      current(store, r);
      if (
        data.command !== "answer" ||
        r.state !== "await_gate" ||
        !q ||
        r.version !== data.expectedVersion ||
        canonical(q) !== canonical(data.gate) ||
        q.revision !== r.revision ||
        q.attempt !== r.attempt ||
        q.evidenceDigest !== evidence(r)
      )
        throw new CommandError(
          "stale",
          "This gate has changed. Open the current gate and review its evidence.",
        );
      requireState(
        typeof data.answer === "string" &&
          data.answer.trim() &&
          data.answer.length <= 8192,
        "Enter an answer of up to 8192 characters.",
      );
      const answer = data.answer.trim();
      requireState(
        !q.choices || q.choices.includes(answer),
        "Choose one of the listed options. Put any feedback in the separate field.",
      );
      requireState(
        data.feedback === undefined ||
          (q.choices &&
            typeof data.feedback === "string" &&
            data.feedback.length <= 8192),
        "Feedback is optional for a choice and must be at most 8192 characters.",
      );
      const feedback = data.feedback?.trim();
      const b = showFactory(store, r.revision).manifest.blueprint;
      const item = b.stages.find((s) => s.name === q.stage);
      requireState(
        item &&
          item.parent === q.parent &&
          item.gateOrder?.[q.index] === q.name,
        "Gate scope changed.",
      );
      try {
        for (const value of Object.values(r.evidence))
          readObject(store.root, value);
      } catch {
        throw new CommandError("conflict", "Missing or changed gate evidence.");
      }
      (r.answers ??= []).push({
        ...q,
        at: new Date().toISOString(),
        actor: userInfo().username,
        answer,
        ...(feedback && { feedback }),
      });
      nextGate(b, r, item, q.index + 1, q.visit);
      save(store, r, "gate_answered");
      if (r.gate) {
        save(store, r, "review_completed");
        predict(store, r);
      }
      return { runId, state: r.state as Run["state"], version: r.version };
    },
  );
}
