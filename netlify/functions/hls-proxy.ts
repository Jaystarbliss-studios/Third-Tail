import { handleHlsProxy } from '../../src/server/apiHandlers';

interface NetlifyContext {
  ip?: string;
}

export default async function handler(
  req: Request,
  context?: NetlifyContext,
): Promise<Response> {
  return handleHlsProxy(req, {
    clientIp: context?.ip,
  });
}
