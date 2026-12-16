import { test } from "node:test";
import assert from "node:assert/strict";
import { readModels } from "./models.ts";

test("Codex catalog exposes only unique visible IDs, efforts and API compatibility", () => {
  const model = {
    slug: "example",
    visibility: "list",
    supported_in_api: false,
    base_instructions: "omit",
    supported_reasoning_levels: [
      { effort: "low" },
      { effort: "low" },
      { effort: "high" },
    ],
  };
  assert.deepEqual(
    readModels({
      models: [
        null,
        { ...model, visibility: "hide", slug: "secret" },
        { ...model, slug: "model\nline" },
        model,
        model,
        {
          slug: "custom",
          visibility: "list",
          supported_reasoning_levels: [null],
        },
      ],
    }),
    [
      { id: "example", levels: ["low", "high"], api: false },
      { id: "custom", levels: null, api: null },
    ],
  );
  assert.deepEqual(readModels({ models: {} }), []);
  assert.deepEqual(readModels(undefined), []);
  assert.equal(
    readModels({
      models: Array.from({ length: 101 }, (_, i) => ({
        ...model,
        slug: "id-" + i,
      })),
    }).length,
    100,
  );
});
