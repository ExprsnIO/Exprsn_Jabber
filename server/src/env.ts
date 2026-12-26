import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

export interface Settings {
  host: string;
  port: number;
  /** Base URL of ejabberd's mod_http_api, without a trailing slash. */
  apiUrl: string;
  apiTimeoutMs: number;
  /** Lower-cased bare JIDs allowed to sign in. Empty: ejabberd's api_permissions decide. */
  adminJids: string[];
  configPath?: string;
  logPath?: string;
  dataDir: string;
  webDir: string;
  catalogPath: string;
  trustProxy: boolean;
  idleMinutes: number;
}

export function loadSettings(env: NodeJS.ProcessEnv = process.env): Settings {
  const number = (name: string, fallback: number) => {
    const n = env[name] ? Number(env[name]) : fallback;
    if (!Number.isFinite(n) || n <= 0) throw new Error(`${name} must be a positive number`);
    return n;
  };
  return {
    host: env.HOST || '127.0.0.1',
    port: number('PORT', 8080),
    apiUrl: (env.EJABBERD_API_URL || 'http://127.0.0.1:5280/api').replace(/\/+$/, ''),
    apiTimeoutMs: number('EJABBERD_API_TIMEOUT', 60) * 1000,
    adminJids: (env.ADMIN_JIDS ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean),
    configPath: env.EJABBERD_CONFIG_PATH || undefined,
    logPath: env.EJABBERD_LOG_PATH || undefined,
    dataDir: path.resolve(root, env.DATA_DIR || 'data'),
    webDir: path.join(root, 'web/dist'),
    catalogPath: path.join(root, 'catalog/catalog.json'),
    trustProxy: env.TRUST_PROXY === 'true',
    idleMinutes: number('SESSION_IDLE_MINUTES', 30),
  };
}
