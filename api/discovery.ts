import type { IncomingMessage, ServerResponse } from "node:http";
import { serveDiscoveryRequest } from "../server/discovery.js";

export default async function handler(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  await serveDiscoveryRequest(req, res);
}
