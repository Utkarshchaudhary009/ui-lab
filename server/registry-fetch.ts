import { lookup } from "node:dns/promises";
import https from "node:https";
import { isBlockedIp, LabError } from "../src/lab/core.js";

const MAX_REGISTRY_RESPONSE_BYTES = 1_000_000;

export async function pinnedRegistryFetch(
  input: string | URL | Request,
  init?: RequestInit,
): Promise<Response> {
  const rawUrl =
    typeof input === "string"
      ? input
      : input instanceof URL
        ? input.toString()
        : input.url;
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== "https:") {
    throw new LabError("Registry URL must use https://", 400);
  }
  const addresses = await lookup(parsed.hostname, { all: true });
  if (addresses.length === 0) {
    throw new LabError(
      `Could not resolve registry host: ${parsed.hostname}`,
      400,
    );
  }
  for (const entry of addresses) {
    if (isBlockedIp(entry.address)) {
      throw new LabError(
        `Registry host resolves to a blocked IP: ${parsed.hostname}`,
        400,
      );
    }
  }
  const chosen = addresses[0];
  if (!chosen) {
    throw new LabError(
      `Could not resolve registry host: ${parsed.hostname}`,
      400,
    );
  }

  const headerMap = new Headers(init?.headers);
  const reqHeaders: Record<string, string> = {
    Host: parsed.host,
  };
  headerMap.forEach((value, key) => {
    reqHeaders[key] = value;
  });

  return new Promise<Response>((resolve, reject) => {
    const req = https.request(
      {
        host: chosen.address,
        family: chosen.family,
        port: parsed.port ? Number(parsed.port) : 443,
        path: `${parsed.pathname}${parsed.search}`,
        method: init?.method ?? "GET",
        headers: reqHeaders,
        servername: parsed.hostname,
      },
      (res) => {
        const chunks: Buffer[] = [];
        let totalBytes = 0;
        let aborted = false;
        res.on("data", (chunk: Buffer) => {
          totalBytes += chunk.length;
          if (totalBytes > MAX_REGISTRY_RESPONSE_BYTES) {
            aborted = true;
            req.destroy(
              new LabError("Registry response exceeded maximum size", 502),
            );
            return;
          }
          chunks.push(chunk);
        });
        res.on("end", () => {
          if (aborted) {
            return;
          }
          const responseHeaders = new Headers();
          for (const [key, value] of Object.entries(res.headers)) {
            if (Array.isArray(value)) {
              for (const item of value) {
                responseHeaders.append(key, item);
              }
            } else if (typeof value === "string") {
              responseHeaders.set(key, value);
            }
          }
          const status = res.statusCode ?? 502;
          const body =
            status === 204 ||
            status === 205 ||
            status === 304 ||
            (status >= 300 && status < 400)
              ? null
              : Buffer.concat(chunks);
          resolve(
            new Response(body, {
              status,
              statusText: res.statusMessage,
              headers: responseHeaders,
            }),
          );
        });
      },
    );
    req.setTimeout(10_000, () => {
      req.destroy(new Error("Registry request timed out"));
    });
    req.on("error", reject);
    req.end();
  });
}
