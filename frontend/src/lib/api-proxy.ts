import { NextRequest, NextResponse } from "next/server";
import fs from "fs";
import path from "path";

// Auto-detect backend port from root .env if not explicitly set
let detectedPort = "9000";
try {
  const rootEnvPath = path.resolve(process.cwd(), "../.env");
  if (fs.existsSync(rootEnvPath)) {
    const content = fs.readFileSync(rootEnvPath, "utf-8");
    const match = content.match(/^PORT\s*=\s*(\d+)/m);
    if (match) detectedPort = match[1];
  }
} catch {
  // fallback default
}

export function getBackendBase(): string {
  if (process.env.BACKEND_URL) {
    return process.env.BACKEND_URL;
  }
  if (process.env.NEXT_PUBLIC_BACKEND_URL) {
    return process.env.NEXT_PUBLIC_BACKEND_URL;
  }
  let detectedPort = "9000";
  try {
    const rootEnvPath = path.resolve(process.cwd(), "../.env");
    if (fs.existsSync(rootEnvPath)) {
      const content = fs.readFileSync(rootEnvPath, "utf-8");
      const match = content.match(/^PORT\s*=\s*(\d+)/m);
      if (match) detectedPort = match[1];
    }
  } catch {
    // fallback default
  }
  return `http://127.0.0.1:${process.env.BACKEND_PORT || detectedPort}`;
}

const API_PREFIX = "/api";

// ─── Types ────────────────────────────────────────────────────────────────────

export interface ProxyOptions {
  path: string;
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  queryParams?: Record<string, string | string[] | undefined>;
  headers?: Record<string, string>;
  timeout?: number;
}

export interface ProxyResult {
  success: boolean;
  data?: unknown;
  error?: string;
  status: number;
  setCookies?: string[];
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function buildBackendUrl(path: string, queryParams?: Record<string, string | string[] | undefined>): string {
  const backendBase = getBackendBase();
  // Ensure path starts with /
  const cleanPath = path.startsWith("/") ? path : `/${path}`;
  // Avoid double /api if path already has /api
  const prefix = cleanPath.startsWith("/api") ? "" : API_PREFIX;
  const url = new URL(`${backendBase}${prefix}${cleanPath}`);

  if (queryParams) {
    for (const [key, value] of Object.entries(queryParams)) {
      if (value === undefined || value === null) continue;
      if (Array.isArray(value)) {
        value.forEach((v) => url.searchParams.append(key, v));
      } else {
        url.searchParams.set(key, value);
      }
    }
  }
  return url.toString();
}

function getSetCookieHeaders(headers: Headers): string[] {
  return (headers as any).getSetCookie?.() ?? [];
}

// ─── Core proxy ───────────────────────────────────────────────────────────────

export async function proxyToBackend(req: NextRequest, options: ProxyOptions): Promise<ProxyResult> {
  const { path, method, body, queryParams, headers: customHeaders, timeout = 30_000 } = options;

  const backendUrl = buildBackendUrl(path, queryParams);
  const cookieHeader = req.headers.get("cookie");

  const headers: Record<string, string> = {
    "Accept": "application/json",
    ...(cookieHeader ? { Cookie: cookieHeader } : {}),
    ...customHeaders,
  };

  // Optional API Key forwarding if configured
  if (process.env.API_KEY) {
    headers["Authorization"] = `Bearer ${process.env.API_KEY}`;
  }

  const fetchOptions: RequestInit = {
    method,
    headers,
  };

  if (body && ["POST", "PUT", "PATCH", "DELETE"].includes(method)) {
    headers["Content-Type"] = "application/json";
    fetchOptions.body = typeof body === "string" ? body : JSON.stringify(body);
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeout);

  let res: Response;
  try {
    res = await fetch(backendUrl, { ...fetchOptions, signal: controller.signal });
  } catch (err) {
    clearTimeout(timeoutId);
    if (err instanceof DOMException && err.name === "AbortError") {
      return { success: false, error: "Request timed out", status: 504 };
    }
    return { success: false, error: `Connection failed to ${backendUrl}: ${String(err)}`, status: 502 };
  }
  clearTimeout(timeoutId);

  const setCookies = getSetCookieHeaders(res.headers);
  const contentType = res.headers.get("content-type") || "";

  if (contentType.includes("application/json")) {
    const data = await res.json().catch(() => null);
    return { success: res.ok, data, status: res.status, setCookies };
  }

  const text = await res.text().catch(() => "");
  return {
    success: res.ok,
    data: text,
    status: res.status,
    setCookies,
  };
}

// ─── Convert result to NextResponse ───────────────────────────────────────────

export function toNextResponse(result: ProxyResult): NextResponse {
  const response = NextResponse.json(
    result.data ?? { detail: result.error || "Internal Server Error" },
    { status: result.status }
  );
  for (const cookie of result.setCookies ?? []) {
    response.headers.append("set-cookie", cookie);
  }
  return response;
}

// ─── Convenience wrappers ─────────────────────────────────────────────────────

export async function proxyGet(
  req: NextRequest,
  path: string,
  queryParams?: Record<string, string | string[] | undefined>,
): Promise<NextResponse> {
  // Merge query params from incoming request
  const mergedParams: Record<string, string | string[] | undefined> = { ...queryParams };
  req.nextUrl.searchParams.forEach((val, key) => {
    if (mergedParams[key] === undefined) {
      mergedParams[key] = val;
    }
  });
  return toNextResponse(await proxyToBackend(req, { path, method: "GET", queryParams: mergedParams }));
}

export async function proxyPost(
  req: NextRequest,
  path: string,
  body?: unknown,
  timeout?: number
): Promise<NextResponse> {
  return toNextResponse(await proxyToBackend(req, { path, method: "POST", body, timeout }));
}

/** POST that reads the JSON body off the incoming request and forwards it. */
export async function proxyPostWithBody(req: NextRequest, path: string, timeout?: number): Promise<NextResponse> {
  let body: unknown = undefined;
  try {
    body = await req.json();
  } catch {
    body = undefined;
  }
  return proxyPost(req, path, body, timeout);
}

export async function proxyPatch(req: NextRequest, path: string, body?: unknown): Promise<NextResponse> {
  return toNextResponse(await proxyToBackend(req, { path, method: "PATCH", body }));
}

export async function proxyPut(req: NextRequest, path: string, body?: unknown): Promise<NextResponse> {
  return toNextResponse(await proxyToBackend(req, { path, method: "PUT", body }));
}

export async function proxyDelete(req: NextRequest, path: string): Promise<NextResponse> {
  return toNextResponse(await proxyToBackend(req, { path, method: "DELETE" }));
}
