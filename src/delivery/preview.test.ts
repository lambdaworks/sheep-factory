import { test } from "node:test";
import assert from "node:assert/strict";
import { drawPreview } from "./preview.ts";
import { checkSvg, PreviewError } from "./render.ts";

const svg = (body: string, attributes = 'width="40" height="20"') =>
  `<svg xmlns="http://www.w3.org/2000/svg" ${attributes}>${body}</svg>`;

test("an SVG keeps its drawing and is bounded in size", () => {
  const drawn = checkSvg(
    '<?xml version="1.0"?><!-- note -->' +
      svg(
        '<defs><linearGradient id="a"><stop offset="0" stop-color="#fff"/></linearGradient></defs><rect width="40" height="20" fill="url(#a)"/><text>a &amp; b</text>',
        'viewBox="0 0 40000 20000"',
      ),
  );
  assert.deepEqual([drawn.width, drawn.height], [2048, 1024]);
  assert.match(drawn.svg, /fill="url\(#a\)"/);
  assert.match(drawn.svg, /a &amp; b/);
  assert.doesNotMatch(drawn.svg, /note|<\?xml/);
});

test("unsafe or malformed SVG is refused", () => {
  const remote = "http://example.invalid/a";
  for (const source of [
    svg("<script>alert(1)</script>"),
    svg('<rect onload="alert(1)"/>'),
    svg("<foreignObject><p>x</p></foreignObject>"),
    svg(`<image href="${remote}"/>`),
    svg('<image href="file:///etc/passwd"/>'),
    svg(`<style>@import url(${remote});</style>`),
    svg(`<style>rect{fill:url(${remote})}</style>`),
    svg("<style>rect{fill:u\\72l(x)}</style>"),
    svg(`<rect fill="url(${remote}#a)"/>`),
    svg(`<rect fill="url('${remote}')"/>`),
    svg('<rect fill="&#117;rl(http://example.invalid)"/>'),
    svg(`<rect style="fill:url(${remote})"/>`),
    svg(`<linearGradient xlink:href="${remote}"/>`),
    svg('<use href="#a"/>'),
    svg('<animate attributeName="x"/>'),
    '<!DOCTYPE svg [<!ENTITY a "b">]>' + svg("&a;"),
    svg("&unknown;"),
    svg("<![CDATA[x]]>"),
    svg("<g>"),
    svg("</g>"),
    svg("") + svg(""),
    svg("", ""),
    svg("", 'width="0" height="10"'),
    svg('<rect x="1" x="2"/>'),
    svg("<g>".repeat(80) + "</g>".repeat(80)),
    svg("<rect/>".repeat(5001)),
    "not an image",
    "",
  ])
    assert.throws(() => checkSvg(source), PreviewError, source.slice(0, 120));
});

test("diagrams are drawn offline with fixed colors", () => {
  for (const source of [
    "flowchart LR\n  A[Retry] --> B{Saved?}\n  B -->|Yes| C[Return]",
    "sequenceDiagram\n  App->>API: Save\n  API-->>App: Saved",
    "stateDiagram-v2\n  [*] --> Open\n  Open --> [*]",
  ]) {
    const drawn = drawPreview("mermaid", source);
    assert.ok("svg" in drawn, JSON.stringify(drawn));
    assert.doesNotMatch(
      drawn.svg,
      /var\(|color-mix|@import|https?:\/\/(?!www\.w3\.org)/,
    );
    assert.deepEqual(drawPreview("mermaid", source), drawn);
  }
});

test("an unsupported diagram and an unsafe image return a reason", () => {
  assert.deepEqual(drawPreview("mermaid", "gantt\n  title Rollout"), {
    reason: "This diagram type or syntax is not supported.",
  });
  assert.deepEqual(drawPreview("svg", svg("<script/>")), {
    reason: "The image contains a script.",
  });
});
