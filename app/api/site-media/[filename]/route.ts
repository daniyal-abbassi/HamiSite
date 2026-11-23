import { open, stat } from "node:fs/promises";
import { NextResponse } from "next/server";
import { MEDIA_CONTENT_TYPES } from "@/lib/media/sniff";
import { siteMediaPath } from "@/lib/media/site-media";

const HEADERS = { "Cache-Control": "public, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff", "Accept-Ranges": "bytes" };

/**
 * Public, immutable section media and fonts (spec 049 research R8). Honours single byte
 * ranges, which Safari/iOS require before it will play an MP4.
 */
export async function GET(request: Request, { params }: { params: Promise<{ filename: string }> }) {
  const { filename } = await params;
  const filePath = siteMediaPath(filename);
  if (!filePath) return new NextResponse(null, { status: 404 });
  const type = MEDIA_CONTENT_TYPES[filename.split(".").at(-1)!];

  let size: number;
  try {
    size = (await stat(filePath)).size;
  } catch {
    return new NextResponse(null, { status: 404 });
  }

  const range = request.headers.get("range");
  let start = 0;
  let end = size - 1;
  let partial = false;
  if (range) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
    if (!m || (m[1] === "" && m[2] === "")) return unsatisfiable(size);
    if (m[1] === "") {
      start = Math.max(0, size - Number(m[2])); // suffix range: last N bytes
    } else {
      start = Number(m[1]);
      if (m[2] !== "") end = Math.min(Number(m[2]), size - 1);
    }
    if (start > end || start >= size) return unsatisfiable(size);
    partial = true;
  }

  const length = end - start + 1;
  const handle = await open(filePath, "r");
  try {
    const buffer = Buffer.alloc(length);
    await handle.read(buffer, 0, length, start);
    return new NextResponse(buffer, {
      status: partial ? 206 : 200,
      headers: {
        ...HEADERS,
        "Content-Type": type,
        "Content-Length": String(length),
        ...(partial ? { "Content-Range": `bytes ${start}-${end}/${size}` } : {}),
      },
    });
  } finally {
    await handle.close();
  }
}

function unsatisfiable(size: number) {
  return new NextResponse(null, { status: 416, headers: { ...HEADERS, "Content-Range": `bytes */${size}` } });
}
