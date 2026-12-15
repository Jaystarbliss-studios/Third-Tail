import { handleAllChannels } from '../../src/server/apiHandlers';

export default async function handler(): Promise<Response> {
  return handleAllChannels();
}
