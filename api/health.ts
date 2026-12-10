import type { IncomingMessage, ServerResponse } from 'node:http';
import { sendNodeJson } from './_shared';

export default function handler(_req: IncomingMessage, res: ServerResponse) {
  sendNodeJson(res, 200, { ok: true });
}
