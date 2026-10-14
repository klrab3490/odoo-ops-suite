import { NextRequest, NextResponse } from "next/server";
import fs from "fs";
import path from "path";

// Auto-detect backend port
let detectedPort = "9000";
try {
  const rootEnvPath = path.resolve(process.cwd(), "../.env");
  if (fs.existsSync(rootEnvPath)) {
    const content = fs.readFileSync(rootEnvPath, "utf-8");
    const match = content.match(/^PORT\s*=\s*(\d+)/m);
    if (match) detectedPort = match[1];
  }
} catch {
  // ignore
}

const BACKEND_BASE =
  process.env.BACKEND_URL ||
  process.env.NEXT_PUBLIC_BACKEND_URL ||
  `http://127.0.0.1:${process.env.BACKEND_PORT || detectedPort}`;

export async function proxyToFastAPI(req: NextRequest, subpath: string): Promise<NextResponse> {
  const url = new URL(`${BACKEND_BASE}/api/${subpath}`);
  // Forward search query params
  req.nextUrl.searchParams.forEach((val, key) => {
    url.searchParams.append(key, val);
  });

  const headers = new Headers();
  headers.set("Accept", "application/json");

  // Optional API Key forwarding if configured
  if (process.env.API_KEY) {
    headers.set("Authorization", `Bearer ${process.env.API_KEY}`);
  }

  let body: BodyInit | undefined = undefined;
  if (["POST", "PUT", "PATCH"].includes(req.method)) {
    headers.set("Content-Type", req.headers.get("content-type") || "application/json");
    try {
      body = await req.text();
    } catch {
      // body empty or not readable
    }
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 60_000);

  try {
    const res = await fetch(url.toString(), {
      method: req.method,
      headers,
      body,
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    const contentType = res.headers.get("content-type") || "";

    if (contentType.includes("application/json")) {
      const data = await res.json();
      return NextResponse.json(data, { status: res.status });
    }

    if (contentType.includes("application/pdf") || contentType.includes("octet-stream")) {
      const buffer = await res.arrayBuffer();
      return new NextResponse(buffer, {
        status: res.status,
        headers: {
          "Content-Type": contentType,
          "Content-Disposition": res.headers.get("content-disposition") || "inline",
        },
      });
    }

    const text = await res.text();
    return new NextResponse(text, {
      status: res.status,
      headers: { "Content-Type": contentType || "text/plain" },
    });
  } catch (err: unknown) {
    clearTimeout(timeoutId);
    const errorMsg = err instanceof Error ? err.message : String(err);
    return NextResponse.json(
      { detail: `Failed to connect to backend at ${url.toString()}: ${errorMsg}` },
      { status: 502 }
    );
  }
}
