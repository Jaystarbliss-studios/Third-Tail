import { handleXtream } from '../../src/server/apiHandlers';

export default async function handler(req: Request): Promise<Response> {
  return handleXtream(req);
}
