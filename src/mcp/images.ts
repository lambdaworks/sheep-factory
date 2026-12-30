import { lstatSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { crc32, inflateSync } from "node:zlib";

const maxBytes = 8 * 1024 * 1024;
const maxImages = 32;
const signature = Buffer.from("89504e470d0a1a0a", "hex");

export function pngSize(bytes: Buffer) {
  if (
    bytes.length < 45 ||
    bytes.length > maxBytes ||
    !bytes.subarray(0, 8).equals(signature) ||
    bytes.readUInt32BE(8) !== 13 ||
    bytes.toString("latin1", 12, 16) !== "IHDR"
  )
    throw Error("Expected a PNG screenshot.");
  const width = bytes.readUInt32BE(16),
    height = bytes.readUInt32BE(20);
  if (
    !width ||
    !height ||
    width > 4096 ||
    height > 4096 ||
    width * height > 8_000_000 ||
    bytes[24] !== 8 ||
    ![2, 6].includes(bytes[25]!) ||
    bytes[26] ||
    bytes[27] ||
    bytes[28]
  )
    throw Error(
      "Use a non-interlaced 8-bit RGB or RGBA screenshot up to 8 megapixels.",
    );
  return { width, height };
}

export function screenshot(bytes: Buffer) {
  const { width, height } = pngSize(bytes);
  const data: Buffer[] = [];
  const chunks: Buffer[] = [signature];
  for (let i = 8; i + 12 <= bytes.length; ) {
    const end = i + 8 + bytes.readUInt32BE(i);
    const kind = bytes.toString("latin1", i + 4, i + 8);
    if (
      end + 4 > bytes.length ||
      crc32(bytes.subarray(i + 4, end)) !== bytes.readUInt32BE(end)
    )
      break;
    if (kind === "IDAT") data.push(bytes.subarray(i + 8, end));
    else if (kind === "IEND" && end === i + 8 && data.length) {
      const stride = 1 + width * (bytes[25] === 6 ? 4 : 3);
      const pixels = inflateSync(Buffer.concat(data), {
        maxOutputLength: height * stride,
      });
      if (pixels.length !== height * stride) break;
      for (let y = 0; y < height; y++)
        if (pixels[y * stride]! > 4) throw Error("Invalid PNG filter.");
      return Buffer.concat([...chunks, bytes.subarray(i, end + 4)]);
    } else if (i !== 8 && (bytes[i + 4]! & 32) === 0) break;
    if (i === 8 || kind === "IDAT") chunks.push(bytes.subarray(i, end + 4));
    i = end + 4;
  }
  throw Error("Invalid PNG screenshot.");
}

type Block = { type: string; mimeType?: string; data?: string; text?: string };

export function imageCollector(log: string) {
  let count = 0,
    total = 0;
  return (result: unknown) => {
    const content = (result as { content?: Block[] })?.content;
    if (!Array.isArray(content)) return;
    const ids: string[] = [];
    for (const block of content) {
      if (block?.type !== "image" || block.mimeType !== "image/png") continue;
      try {
        if (
          count >= maxImages ||
          typeof block.data !== "string" ||
          block.data.length > Math.ceil(maxBytes / 3) * 4
        )
          throw Error();
        const png = screenshot(Buffer.from(block.data, "base64"));
        if (total + png.length > 32 * 1024 * 1024) throw Error();
        const id = "image-" + ++count;
        writeFileSync(log + "." + id, png, { mode: 0o600, flag: "wx" });
        total += png.length;
        ids.push(id);
      } catch {
        ids.push("unavailable");
      }
    }
    if (ids.length)
      content.push({
        type: "text",
        text:
          "Sheep Factory PNG sources in image order: " +
          ids.join(", ") +
          ". Return selected images as artifacts with type png and the exact source ID.",
      });
  };
}

export function capturedImage(log: string, source: string) {
  if (!/^image-[1-9]\d?$/.test(source))
    throw Error("Expected a screenshot ID from this stage.");
  const path = log + "." + source;
  const info = lstatSync(path, { throwIfNoEntry: false });
  if (!info?.isFile() || info.nlink !== 1 || info.size > maxBytes)
    throw Error("No matching screenshot from this stage.");
  const bytes = readFileSync(path);
  pngSize(bytes);
  return bytes;
}

export function discardUnusedImages(log: string, keep: string[]) {
  for (let i = 1; i <= maxImages; i++) {
    const id = "image-" + i;
    if (!keep.includes(id)) rmSync(log + "." + id, { force: true });
  }
}
