import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { NextConfig } from "next";

function loadRootEnvFile(filename: string) {
  const filePath = resolve(process.cwd(), "../..", filename);
  if (!existsSync(filePath)) return;

  const content = readFileSync(filePath, "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIdx = line.indexOf("=");
    if (eqIdx === -1) continue;
    const key = line.slice(0, eqIdx).trim();
    let value = line.slice(eqIdx + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (key && process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

loadRootEnvFile(".env.local");
loadRootEnvFile(".env");

const nextConfig: NextConfig = {
  serverExternalPackages: ["web-push"],
  experimental: {
    proxyClientMaxBodySize: "30mb",
  },
  transpilePackages: [
    "@interlink/billing",
    "@interlink/database",
    "@interlink/types",
    "@interlink/validation",
    "@interlink/utils",
  ],
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "cdn.pixabay.com",
      },
    ],
  },
};

export default nextConfig;
