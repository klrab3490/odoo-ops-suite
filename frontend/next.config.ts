import type { NextConfig } from "next";
import fs from "fs";
import path from "path";

// Auto-detect backend port from root .env if not explicitly set
let detectedBackendPort = "9000";
try {
  const rootEnvPath = path.resolve(process.cwd(), "../.env");
  if (fs.existsSync(rootEnvPath)) {
    const content = fs.readFileSync(rootEnvPath, "utf-8");
    const match = content.match(/^PORT\s*=\s*(\d+)/m);
    if (match) {
      detectedBackendPort = match[1];
    }
  }
} catch {
  // fallback default
}

const backendPort = process.env.BACKEND_PORT || process.env.API_PORT || detectedBackendPort;
const backendUrl = process.env.BACKEND_URL || `http://127.0.0.1:${backendPort}`;

const nextConfig: NextConfig = {
  output: "standalone",
  async rewrites() {
    return [
      {
        source: "/api/:path*",
        destination: `${backendUrl}/api/:path*`,
      },
      {
        source: "/docs",
        destination: `${backendUrl}/docs`,
      },
      {
        source: "/openapi.json",
        destination: `${backendUrl}/openapi.json`,
      },
      {
        source: "/redoc",
        destination: `${backendUrl}/redoc`,
      },
    ];
  },
};

export default nextConfig;
