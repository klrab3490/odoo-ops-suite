import { NextRequest } from "next/server";
import {
  proxyGet,
  proxyPostWithBody,
  proxyPut,
  proxyPatch,
  proxyDelete,
} from "@/lib/api-proxy";

export async function GET(req: NextRequest, { params }: { params: Promise<{ path: string[] }> }) {
  const resolvedParams = await params;
  const path = "/" + (resolvedParams.path || []).join("/");
  return proxyGet(req, path);
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ path: string[] }> }) {
  const resolvedParams = await params;
  const path = "/" + (resolvedParams.path || []).join("/");
  return proxyPostWithBody(req, path);
}

export async function PUT(req: NextRequest, { params }: { params: Promise<{ path: string[] }> }) {
  const resolvedParams = await params;
  const path = "/" + (resolvedParams.path || []).join("/");
  const body = await req.json().catch(() => undefined);
  return proxyPut(req, path, body);
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ path: string[] }> }) {
  const resolvedParams = await params;
  const path = "/" + (resolvedParams.path || []).join("/");
  const body = await req.json().catch(() => undefined);
  return proxyPatch(req, path, body);
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ path: string[] }> }) {
  const resolvedParams = await params;
  const path = "/" + (resolvedParams.path || []).join("/");
  return proxyDelete(req, path);
}
