import { CommandError } from "../contract.ts";
import { requireState } from "../delivery/git.ts";
import type { Store } from "../storage/store.ts";
import { discardDraft, openDraft, prepareDraft, saveDraft } from "./editor.ts";
import { checkout } from "./repository.ts";
import { active, starterDestination } from "./revisions.ts";
import { visualFactory } from "./visual.ts";

type Input = Record<string, unknown>;

export function openEditor(store: Store, input: Input) {
  const root = checkout(store);
  const draft = openDraft(
    store,
    root?.unactivated &&
      !root.decision &&
      input.source === active(store).activeRevision
      ? { ...input, source: root.saved }
      : input,
  );
  const result = visualFactory(store, {
    source: draft.source,
    token: draft.token,
    edits: draft.edits,
    changes: {},
    skills: [],
  });
  return {
    ...draft,
    ...result,
    destination: starterDestination(store, draft.source),
  };
}

// Only incomplete form input needs an overlay. Converted fields use the
// same file edits as YAML, so switching views cannot fork a second draft.
export function autosave(store: Store, input: Input) {
  const { visual } = input;
  let edits = input.edits;
  let diagnostic;
  if (visual === null) {
    diagnostic = prepareDraft(
      store,
      { ...input, mode: "edit" },
      false,
    ).diagnostic;
  } else {
    const { changes, skills, index } = visual as Input;
    requireState(
      changes &&
        typeof changes === "object" &&
        !Array.isArray(changes) &&
        Object.values(changes).every((v) => typeof v === "string") &&
        Array.isArray(skills) &&
        skills.every(
          (s) =>
            s &&
            typeof s.name === "string" &&
            typeof s.worker === "string" &&
            (s.body === null || typeof s.body === "string"),
        ) &&
        Number(index) >= 0 &&
        Number.isSafeInteger(index),
      "Invalid form draft.",
    );
    const before = visualFactory(store, { ...input, changes: {}, skills: [] });
    const form = before.form;
    requireState(
      form &&
        Number(index) <= form.stages.length + 1 &&
        Object.keys(changes).every((key) => Object.hasOwn(form.values, key)) &&
        skills.every(
          (s) =>
            (!s.worker ||
              form.workers.some((worker) => worker.name === s.worker)) &&
            (s.fresh === true
              ? s.body !== null
              : form.skills.some(
                  (skill) => skill.worker === s.worker && skill.name === s.name,
                )),
        ),
      "Select a valid form field or skill.",
    );
    try {
      const result = visualFactory(store, { ...input, changes, skills });
      diagnostic = result.diagnostic;
      edits = result.edits ?? edits;
    } catch (error) {
      if (!(error instanceof CommandError) || error.code !== "conflict")
        throw error;
      diagnostic = { message: error.message };
    }
    if (diagnostic) {
      const saved = saveDraft(store, input, {
        changes,
        skills,
        index,
        diagnostic,
      });
      return { ...saved, diagnostic };
    }
  }
  if (Array.isArray(edits) && !edits.length && !diagnostic) {
    discardDraft(store, input.token);
    return { token: null };
  }
  return { ...saveDraft(store, { ...input, edits }), diagnostic };
}
