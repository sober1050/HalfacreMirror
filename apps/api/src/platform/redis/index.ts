import { createClient } from 'redis';
import { safeDiagnostics } from '../observability/diagnostics.js';

export type RedisConnection = ReturnType<typeof createClient>;

/** One connection owned by bootstrap; never buffer authentication while Redis is unavailable. */
export async function createRedis(
  url: string,
  reportError?: (diagnostics: ReturnType<typeof safeDiagnostics>) => void,
): Promise<RedisConnection> {
  let connected = false;
  const client = createClient({
    url,
    disableOfflineQueue: true,
    commandOptions: { timeout: 5000 },
    socket: {
      connectTimeout: 5000,
      reconnectStrategy: (retries) =>
        !connected && retries >= 2 ? false : Math.min(100 * 2 ** retries, 3000),
    },
  });
  client.on('error', (error) => reportError?.(safeDiagnostics(error)));
  try {
    await client.connect();
    connected = true;
    return client;
  } catch (error) {
    if (client.isOpen) client.destroy();
    throw error;
  }
}

export async function closeRedis(client: RedisConnection): Promise<void> {
  if (!client.isOpen) return;
  if (client.isReady) await client.close();
  else client.destroy();
}
