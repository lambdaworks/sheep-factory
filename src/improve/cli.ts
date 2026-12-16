import { readFileSync } from "node:fs";
import { CommandError, id } from "../contract.ts";
import { type Store } from "../storage/store.ts";
import { review, revisionHistory } from "../activation/service.ts";
import { draft, reject, replay, showProposal } from "./project.ts";
import { illustration } from "./replay.ts";

export function improveCommand(store: Store, args: string[]) {
  const [action, key, option] = args;
  if (!args.length || (action === "list" && args.length === 1))
    return review(store);
  if (action === "history" && args.length === 1) return revisionHistory(store);
  const proposal = id(key);
  if (action === "show" && args.length === 2)
    return showProposal(store, proposal);
  if (action === "draft" && args.length <= 3) {
    let rules: unknown = null;
    if (option === "--illustrative") rules = illustration;
    else if (option === "--protocol") {
      try {
        rules = JSON.parse(readFileSync(0, "utf8"));
      } catch {
        throw new CommandError(
          "invalid",
          "Supply a JSON project protocol on stdin.",
        );
      }
      if (!rules)
        throw new CommandError("invalid", "Supply the complete protocol.");
    } else if (option !== undefined)
      throw new CommandError(
        "invalid",
        "Choose --protocol, --illustrative or omit for exploratory replay.",
      );
    const item = draft(store, proposal, rules);
    return showProposal(store, item.proposal).draft;
  }
  if (action === "compare" && args.length === 2) {
    const { comparison } = replay(store, proposal);
    return showProposal(store, proposal).comparisons.find(
      (c) => c.digest === comparison,
    )!;
  }
  if (action === "reject" && args.length === 3)
    return reject(store, proposal, option);
  throw new CommandError(
    "invalid",
    "Use improve list, history, examples, draft PATTERN, show ID, compare ID or reject ID REASON.",
  );
}
