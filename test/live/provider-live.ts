import { test } from "node:test";
import { rmSync } from "node:fs";
import assert from "node:assert/strict";
import { scratch, isolated } from "../../src/delivery/isolation.ts";

test("the model worker can establish a secure provider connection without credentials", () => {
  const cwd = scratch();
  try {
    const result = isolated(
      cwd,
      [
        "-e",
        `
 const connection=require("node:tls").connect({host:"chatgpt.com",port:443,servername:"chatgpt.com"},()=>{console.log("connected");connection.destroy()});
 connection.on("error",e=>console.log(e.code,e.syscall));
 `,
      ],
      "",
      process.execPath,
      12000,
      "probe",
    );
    assert.equal(
      result.stdout.trim(),
      "connected",
      result.error?.message || result.stdout,
    );
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
