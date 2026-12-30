import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { imageCollector } from "../../src/mcp/images.ts";
import { brokerLog } from "../../src/mcp/launch.ts";

export const samplePng =
  "iVBORw0KGgoAAAANSUhEUgAAAAIAAAADCAYAAAC56t6BAAAAC0lEQVR4nGNgwAkAABsAAco8Sg0AAAAASUVORK5CYII=";

export function screenshot(directory: string) {
  const log = join(directory, brokerLog);
  writeFileSync(log, "");
  imageCollector(log)({
    content: [{ type: "image", mimeType: "image/png", data: samplePng }],
  });
  return {
    type: "png",
    source: "image-1",
    name: "Card",
    description: "A portrait card",
  };
}
