import type { IncomingMessage, ServerResponse } from "node:http";
import { serveLabRequest } from "../../../../../server/http.js";

export default async function handler(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  await serveLabRequest(req, res);
}
