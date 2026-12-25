import { readFileSync } from "node:fs";

export const sourceLimit = 256 * 1024;
const elementLimit = 5000;
const depthLimit = 64;
const longestSide = 2048;
const elements = new Set(
  (
    "svg g defs title desc style path rect circle ellipse line polyline " +
    "polygon text tspan linearGradient radialGradient stop clipPath mask " +
    "pattern marker"
  ).split(" "),
);
const namespaces = new Map([
  ["xmlns", "http://www.w3.org/2000/svg"],
  ["xmlns:xlink", "http://www.w3.org/1999/xlink"],
]);
const attribute = /\s+([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"<]*)"|'([^'<]*)')/y;
const tag = /<([A-Za-z][\w:-]*)/y;
const tagEnd = /\s*(\/?)>/y;
const closing = /<\/([A-Za-z][\w:-]*)\s*>/y;
const reference = /&(?!(?:amp|lt|gt|quot|apos|#\d{1,7}|#x[\da-fA-F]{1,6});)/;

export class PreviewError extends Error {}
const refuse = (reason: string): never => {
  throw new PreviewError(reason);
};

function styleValue(value: string) {
  if (/[@\\]|&(?!quot;|apos;|amp;)|expression\s*\(/i.test(value))
    refuse("The image uses unsupported styles.");
  for (const [, target] of value.matchAll(/url\s*\(([^)]*)/gi))
    if (!/^\s*(?:"|'|&quot;|&apos;)?#[\w.-]+/.test(target!))
      refuse("The image refers to another file.");
}

function attributeValue(name: string, value: string) {
  if (/^on/i.test(name)) refuse("The image contains a script.");
  if (/^xmlns(:|$)/.test(name)) {
    if (namespaces.get(name) !== value)
      refuse("The image uses unsupported markup.");
    return;
  }
  if (/(^|:)(href|src|base)$/i.test(name) && !/^#[\w.-]+$/.test(value))
    refuse("The image refers to another file.");
  if (reference.test(value)) refuse("The image contains invalid markup.");
  if (/&#|url|@|\\/i.test(value) || name === "style") styleValue(value);
}

function size(attributes: Map<string, string>) {
  const number = (value?: string) => {
    const match = /^\s*(\d+(?:\.\d+)?)(?:px)?\s*$/.exec(value ?? "");
    return match ? Number(match[1]) : undefined;
  };
  const box = attributes
    .get("viewBox")
    ?.trim()
    .split(/[\s,]+/)
    .map(Number);
  if (box && (box.length !== 4 || !box.every(Number.isFinite)))
    refuse("The image has no valid size.");
  const width = number(attributes.get("width")) ?? box?.[2] ?? 0;
  const height = number(attributes.get("height")) ?? box?.[3] ?? 0;
  if (![width, height].every((side) => side > 0 && side <= 100000))
    refuse("The image has no valid size.");
  const scale = Math.min(1, longestSide / Math.max(width, height));
  attributes.set("viewBox", (box ?? [0, 0, width, height]).join(" "));
  const result = {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
  attributes.set("width", String(result.width));
  attributes.set("height", String(result.height));
  return result;
}

export function checkSvg(source: string) {
  if (Buffer.byteLength(source) > sourceLimit * 4)
    refuse("The image is too large to preview.");
  const input = source
    .replace(/^\uFEFF?\s*(?:<\?xml [^?<>]*\?>)?/, "")
    .replace(/<!--(?:(?!-->)[^])*-->/g, "")
    .trim();
  const open: string[] = [];
  let output = "",
    count = 0,
    at = 0,
    dimensions: { width: number; height: number } | undefined;
  const take = (pattern: RegExp) => {
    pattern.lastIndex = at;
    const match = pattern.exec(input);
    if (match) at = pattern.lastIndex;
    return match;
  };
  while (at < input.length) {
    if (input[at] !== "<") {
      const next = input.indexOf("<", at);
      const text = input.slice(at, next < 0 ? undefined : next);
      if (!open.length || reference.test(text))
        refuse("The image contains invalid markup.");
      if (open.at(-1) === "style") styleValue(text);
      output += text.replaceAll(">", open.at(-1) === "style" ? ">" : "&gt;");
      at += text.length;
      continue;
    }
    const end = take(closing);
    if (end) {
      if (open.pop() !== end[1]) refuse("The image contains invalid markup.");
      output += "</" + end[1] + ">";
      continue;
    }
    const start = take(tag);
    if (!start) refuse("The image uses unsupported markup.");
    const name = start![1]!;
    if (name === "script") refuse("The image contains a script.");
    if (!elements.has(name) || open.at(-1) === "style")
      refuse("The image uses the unsupported element “" + name + "”.");
    if (++count > elementLimit || open.length >= depthLimit)
      refuse("The image is too complex to preview.");
    if (!open.length && (count > 1 || name !== "svg"))
      refuse("Expected one SVG image.");
    const attributes = new Map<string, string>();
    for (let match = take(attribute); match; match = take(attribute)) {
      const value = match[2] ?? match[3] ?? "";
      if (attributes.has(match[1]!))
        refuse("The image contains invalid markup.");
      attributeValue(match[1]!, value);
      if (!match[1]!.startsWith("data-"))
        attributes.set(match[1]!, value.replaceAll('"', "&quot;"));
    }
    if (count === 1) {
      dimensions = size(attributes);
      attributes.set("xmlns", namespaces.get("xmlns")!);
    }
    const finish = take(tagEnd);
    if (!finish) refuse("The image contains invalid markup.");
    output += "<" + name;
    for (const [key, value] of attributes) output += ` ${key}="${value}"`;
    output += finish![1] ? "/>" : ">";
    if (!finish![1]) open.push(name);
  }
  if (!dimensions || open.length) refuse("The image is incomplete.");
  return { svg: output, ...dimensions! };
}

function split(value: string) {
  const parts = [""];
  let depth = 0;
  for (const char of value) {
    if (char === "(") depth++;
    if (char === ")") depth--;
    if (char === "," && !depth) parts.push("");
    else parts[parts.length - 1] += char;
  }
  return parts.map((part) => part.trim());
}

function calls(
  value: string,
  name: string,
  replace: (body: string) => string,
): string {
  let output = "",
    from = 0;
  for (;;) {
    const start = value.indexOf(name + "(", from);
    if (start < 0) return output + value.slice(from);
    let end = start + name.length,
      depth = 0;
    do {
      if (value[end] === "(") depth++;
      if (value[end] === ")") depth--;
      end++;
    } while (depth && end < value.length);
    output +=
      value.slice(from, start) +
      replace(value.slice(start + name.length + 1, end - 1));
    from = end;
  }
}

function mix(body: string) {
  const [, first = "", second = ""] = split(body);
  const [, a, share] = /^(#[\da-f]{6})\s+([\d.]+)%$/i.exec(first) ?? [];
  const [, b] = /^(#[\da-f]{6})(?:\s+[\d.]+%)?$/i.exec(second) ?? [];
  if (!a || !b) return refuse("The diagram uses unsupported colors.");
  const channel = (color: string, i: number) =>
    parseInt(color.slice(1 + i * 2, 3 + i * 2), 16);
  const ratio = Number(share) / 100;
  return (
    "#" +
    [0, 1, 2]
      .map((i) =>
        Math.round(channel(a, i) * ratio + channel(b, i) * (1 - ratio))
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")
  );
}

export function flatten(svg: string) {
  const variables = new Map<string, string>();
  for (const [, name, value] of svg.matchAll(/(--[\w-]+)\s*:\s*([^;"}]+)/g))
    variables.set(name!, value!.trim());
  const resolve = (value: string, depth = 0): string => {
    if (depth > 12) return refuse("The diagram uses unsupported colors.");
    const plain = calls(value, "var", (body) => {
      const [name = "", fallback] = split(body);
      return resolve(variables.get(name) ?? fallback ?? "none", depth + 1);
    });
    return calls(plain, "color-mix", mix);
  };
  return resolve(
    svg
      .replace(/@import[^\n]*\n/g, "\n")
      .replace(/\/\*(?:(?!\*\/)[^])*\*\//g, "")
      .replace(/^\s*--[\w-]+\s*:[^;]*;$/gm, "")
      .replace(/ style="--[^"]*"/, "")
      .replace(/font-family:[^;]*;/g, "font-family: Helvetica, Arial;"),
  );
}

async function drawDiagram(source: string, dark: boolean) {
  const { renderMermaidSVG } = await import("beautiful-mermaid");
  let svg: string;
  try {
    svg = renderMermaidSVG(source, {
      ...(dark
        ? { bg: "#161618", fg: "#eeeeee" }
        : { bg: "#ffffff", fg: "#222222" }),
      padding: 16,
    });
  } catch {
    return refuse("This diagram type or syntax is not supported.");
  }
  return checkSvg(flatten(svg));
}

if (import.meta.main) {
  try {
    const source = readFileSync("source", "utf8");
    const preview =
      process.argv[2] === "mermaid"
        ? await drawDiagram(source, process.argv[3] === "dark")
        : checkSvg(source);
    console.log(JSON.stringify(preview));
  } catch (error) {
    console.log(
      JSON.stringify({
        reason:
          error instanceof PreviewError
            ? error.message
            : "The preview could not be drawn.",
      }),
    );
  }
}
