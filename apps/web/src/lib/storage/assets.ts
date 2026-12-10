import "server-only";

import { Files } from "files-sdk";
import { neon } from "files-sdk/neon";
import { objectStorageEnvironmentSchema } from "@interlink/validation";

const ASSETS_BUCKET = "assets";
const PUBLIC_ASSET_FOLDERS = new Set(["avatars", "reels", "posts"]);

function normalizeEnvValue(value: string | undefined): string {
  if (!value) return "";
  return value.trim().replace(/^["']|["']$/g, "").trim();
}

function getNormalizedStorageConfig() {
  return objectStorageEnvironmentSchema.safeParse({
    AWS_ACCESS_KEY_ID: normalizeEnvValue(process.env.AWS_ACCESS_KEY_ID),
    AWS_SECRET_ACCESS_KEY: normalizeEnvValue(process.env.AWS_SECRET_ACCESS_KEY),
    AWS_ENDPOINT_URL_S3: normalizeEnvValue(process.env.AWS_ENDPOINT_URL_S3),
    AWS_REGION: normalizeEnvValue(
      process.env.AWS_REGION || process.env.NEON_STORAGE_REGION,
    ),
  });
}

export function isObjectStorageConfigured(): boolean {
  return getNormalizedStorageConfig().success;
}

let filesClient: Files | undefined;
let filesClientSignature = "";

export function getAssetsStorage(): Files {
  const parsed = getNormalizedStorageConfig();
  if (!parsed.success) {
    throw new Error(
      "Neon Object Storage is not configured. Set AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, AWS_ENDPOINT_URL_S3, and AWS_REGION.",
    );
  }

  const signature = `${parsed.data.AWS_ENDPOINT_URL_S3}|${parsed.data.AWS_REGION}|${parsed.data.AWS_ACCESS_KEY_ID}`;
  if (!filesClient || filesClientSignature !== signature) {
    filesClient = new Files({
      adapter: neon({
        bucket: ASSETS_BUCKET,
        endpoint: parsed.data.AWS_ENDPOINT_URL_S3,
        region: parsed.data.AWS_REGION,
        accessKeyId: parsed.data.AWS_ACCESS_KEY_ID,
        secretAccessKey: parsed.data.AWS_SECRET_ACCESS_KEY,
      }),
    });
    filesClientSignature = signature;
  }

  return filesClient;
}

export async function uploadAsset(
  key: string,
  body: Buffer | Uint8Array,
  contentType: string,
) {
  const storage = getAssetsStorage();
  await storage.upload(key, body, { contentType });
  return { key, bucket: ASSETS_BUCKET };
}

export async function getPresignedAssetUrl(key: string, expiresIn = 3600): Promise<string> {
  const storage = getAssetsStorage();
  return storage.url(key, { expiresIn });
}

export async function getSignedUploadTarget(
  key: string,
  contentType: string,
  expiresIn = 900,
) {
  const storage = getAssetsStorage();
  return storage.signedUploadUrl(key, { expiresIn, contentType });
}

export async function assetExists(key: string): Promise<boolean> {
  const storage = getAssetsStorage();
  return storage.exists(key);
}

export async function downloadAssetBytes(key: string): Promise<Uint8Array> {
  const storage = getAssetsStorage();
  const file = await storage.download(key);
  return new Uint8Array(await file.arrayBuffer());
}

export async function deleteAsset(key: string): Promise<void> {
  const storage = getAssetsStorage();
  await storage.delete(key);
}

/**
 * Extracts a canonical Neon Object Storage key from `/api/v1/storage/file?key=...`
 * or a raw folder/key reference when it belongs to a public media folder.
 */
export function extractPublicStorageKey(urlOrKey: string | null | undefined): string | null {
  if (!urlOrKey) return null;
  const trimmed = urlOrKey.trim();
  if (!trimmed) return null;

  let candidateKey: string;
  if (trimmed.startsWith("/api/v1/storage/file")) {
    try {
      const parsed = new URL(trimmed, "https://interlink.local");
      candidateKey = parsed.searchParams.get("key") ?? "";
    } catch {
      return null;
    }
  } else if (!trimmed.includes("://") && !trimmed.startsWith("/") && !trimmed.startsWith("data:")) {
    candidateKey = trimmed;
  } else {
    return null;
  }

  if (!candidateKey || candidateKey.includes("..")) return null;
  const folder = candidateKey.split("/")[0] ?? "";
  return PUBLIC_ASSET_FOLDERS.has(folder) ? candidateKey : null;
}

/**
 * Resolves public feed/reel media URLs to direct presigned S3 URLs when object
 * storage is configured so `<video>` range requests stream straight from storage
 * without extra redirect hops. Falls back to the input URL untouched when unconfigured.
 */
export async function resolvePublicAssetUrl(
  urlOrKey: string | null | undefined,
  expiresIn = 21600,
): Promise<string | null> {
  if (!urlOrKey) return null;
  const key = extractPublicStorageKey(urlOrKey);
  if (!key || !isObjectStorageConfigured()) {
    return urlOrKey;
  }
  try {
    return await getPresignedAssetUrl(key, expiresIn);
  } catch {
    return urlOrKey;
  }
}
