import { test } from "node:test";
import assert from "node:assert/strict";
import { panelElements } from "../support/panel-elements.ts";

test("Workflow shows a placeholder until its editor opens", async (t) => {
  const { labels, element } = panelElements(t);
  const { blueprint } = await import(
    new URL("../../mod/views/blueprint.js", import.meta.url).href
  );
  const opening = (state: object) => {
    labels.length = 0;
    blueprint(
      {
        state: {
          page: "Blueprint",
          online: true,
          loading: false,
          pending: false,
          notice: "",
          data: {
            activeRevision: "rev",
            revisions: [],
            graph: {
              revision: "rev",
              ready: true,
              stages: [{ promptSource: "factory.yaml" }],
            },
          },
          ...state,
        },
      },
      element("body"),
    );
    return labels.includes("Opening factory…");
  };
  assert.equal(opening({ loading: true }), true);
  assert.equal(opening({ pending: true }), true);
  assert.equal(opening({}), false);
  assert.equal(opening({ loading: true, online: false }), false);
  assert.equal(opening({ loading: true, notice: "Failed" }), false);
  assert.equal(opening({ loading: true, revision: "older" }), false);
});
