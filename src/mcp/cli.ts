import { readFileSync } from "node:fs";
import { CommandError } from "../contract.ts";
import { Store } from "../storage/store.ts";
import {
  approveServer,
  checkServer,
  forgetCredentials,
  harnessServers,
  listServers,
  revokeServer,
  setSecret,
  signInServer,
} from "./service.ts";

const usage =
  "Use factory mcp list, harnesses, approve NAME, revoke NAME, check NAME, token NAME SECRET (value on stdin), sign-in NAME or forget NAME.";

export async function mcpCommand(root: string, args: string[]) {
  const [command, name, secret, ...rest] = args;
  if (rest.length) throw new CommandError("invalid", usage);
  const store = new Store(root);
  try {
    switch (command) {
      case "list":
        return { servers: listServers(store) };
      case "harnesses":
        return { harnesses: harnessServers(store) };
      case "approve":
        return await approveServer(store, name);
      case "revoke":
        return revokeServer(store, name);
      case "check":
        return await checkServer(store, name);
      case "token": {
        const value = readFileSync(0, "utf8").replace(/\r?\n$/, "");
        return await setSecret(store, name, secret, value);
      }
      case "sign-in":
        return await signInServer(store, name);
      case "forget":
        return forgetCredentials(store, name);
      default:
        throw new CommandError("invalid", usage);
    }
  } finally {
    store.close();
  }
}
