import { handleXtreamEpg } from '../../src/server/apiHandlers';

export default async function handler(req: Request): Promise<Response> {
  return handleXtreamEpg(req);
}
