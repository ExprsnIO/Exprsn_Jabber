import { buildApp } from './app.ts';
import { loadSettings } from './env.ts';

const settings = loadSettings();
const app = await buildApp(settings, { logger: true });
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => void app.close().then(() => process.exit(0)));
}
await app.listen({ host: settings.host, port: settings.port });
