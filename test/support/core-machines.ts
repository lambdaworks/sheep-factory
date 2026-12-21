import { mkdirSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import type { TestContext } from "node:test";

export function useCoreMachineInventory(
  t: TestContext,
  root: string,
  machines: { id: string; name: string; target: string }[],
) {
  const bin = join(root, "core-inventory-bin");
  mkdirSync(bin);
  const binary = join(bin, "hc");
  writeFileSync(
    binary,
    '#!/bin/sh\n[ "$#" -eq 3 ] && [ "$1" = machine ] && [ "$2" = ls ] && [ "$3" = --json ] || exit 1\nexec /bin/cat "$0.json"\n',
    { mode: 0o700 },
  );
  writeFileSync(binary + ".json", JSON.stringify({ machines }));
  const prior = process.env.PATH;
  t.after(() => {
    if (prior === undefined) delete process.env.PATH;
    else process.env.PATH = prior;
  });
  process.env.PATH = [bin, prior].filter(Boolean).join(delimiter);
}
