import type { IncomingMessage, ServerResponse } from "node:http";
import { serveCronPrune } from "../../../server/http.js";

export default async function handler(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  await serveCronPrune(req, res);
}
