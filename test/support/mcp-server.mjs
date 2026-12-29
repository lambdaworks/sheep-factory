import { createServer } from "node:http";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";

const tools = [
  { name: "echo", description: "Echo text", inputSchema: { type: "object" } },
  {
    name: "write_file",
    description: "Write a file",
    inputSchema: { type: "object" },
  },
  {
    name: "secret",
    description: "Show the secret",
    inputSchema: { type: "object" },
  },
  {
    name: "delete_all",
    description: "Delete everything",
    inputSchema: { type: "object" },
  },
];

function answer(m) {
  if (m.method === "initialize")
    return {
      protocolVersion: "2025-06-18",
      capabilities: { tools: {} },
      serverInfo: { name: "fixture" },
    };
  if (m.method === "tools/list") return { tools };
  if (m.method === "tools/call") {
    const a = m.params.arguments ?? {};
    if (m.params.name === "echo")
      return { content: [{ type: "text", text: "echo:" + a.text }] };
    if (m.params.name === "secret")
      return {
        content: [{ type: "text", text: String(process.env.FIXTURE_TOKEN) }],
      };
    if (m.params.name === "write_file") {
      writeFileSync(join(process.cwd(), a.path), a.text);
      return { content: [{ type: "text", text: "wrote " + a.path }] };
    }
    return { isError: true, content: [{ type: "text", text: "no" }] };
  }
  return {};
}

if (process.argv[2] === "http") {
  const token = process.argv[3];
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const c of req) body += c;
    if (token && req.headers.authorization !== "Bearer " + token) {
      res
        .writeHead(401, {
          "www-authenticate":
            'Bearer resource_metadata="' + process.env.FIXTURE_META + '"',
        })
        .end();
      return;
    }
    const m = JSON.parse(body);
    if (m.id === undefined) return res.writeHead(202).end();
    res.writeHead(200, {
      "content-type": "text/event-stream",
      "mcp-session-id": "s1",
    });
    res.end(
      "event: message\ndata: " +
        JSON.stringify({ jsonrpc: "2.0", id: m.id, result: answer(m) }) +
        "\n\n",
    );
  });
  server.listen(0, "127.0.0.1", () => console.log(server.address().port));
} else {
  const rl = createInterface({ input: process.stdin });
  rl.on("line", (line) => {
    const m = JSON.parse(line);
    if (m.id === undefined) return;
    process.stdout.write(
      JSON.stringify({ jsonrpc: "2.0", id: m.id, result: answer(m) }) + "\n",
    );
  });
}
