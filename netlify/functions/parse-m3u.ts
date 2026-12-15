import { handleParseM3u } from '../../src/server/apiHandlers';

export default async function handler(req: Request): Promise<Response> {
  return handleParseM3u(req);
}
