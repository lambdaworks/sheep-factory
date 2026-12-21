import { execFileSync } from "node:child_process";
import { hash } from "../digest.ts";
import { herdrBinary } from "../runtime/herdr-binary.ts";

export function herdrMachines(binary = herdrBinary("hc")) {
  try {
    const reply = JSON.parse(
      execFileSync(binary, ["machine", "ls", "--json"], {
        encoding: "utf8",
        timeout: 3000,
        maxBuffer: 256 * 1024,
        stdio: ["ignore", "pipe", "ignore"],
      }),
    );
    if (!Array.isArray(reply?.machines)) return [];
    const profiles = new Map<
      string,
      { id: string; target: string; label: string; enabled: boolean }
    >();
    for (const machine of reply.machines) {
      if (
        typeof machine?.id !== "string" ||
        !machine.id ||
        typeof machine.name !== "string" ||
        !machine.name ||
        typeof machine.target !== "string" ||
        !machine.target ||
        machine.temporary ||
        machine.network ||
        machine.via ||
        machine.blocked
      )
        continue;
      // One Core can have more than one SSH address. Keep the address pinned,
      // and leave the editable display name out of the resulting identity.
      const id = hash(JSON.stringify([machine.id, machine.target]));
      if (!profiles.has(id))
        profiles.set(id, {
          id,
          target: machine.target,
          label: machine.name,
          enabled: true,
        });
    }
    return [...profiles.values()];
  } catch {
    return [];
  }
}
