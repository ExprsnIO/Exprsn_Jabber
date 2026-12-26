import fs from 'node:fs/promises';
import path from 'node:path';

export interface AuditEntry {
  time: string;
  jid: string;
  ip: string;
  action: string;
  details?: unknown;
  ok: boolean;
  error?: string;
}

const SECRET = /pass|secret|token|hash|_key$/i;

/** Copies a value, masking anything stored under a secret-looking name. */
export function redact(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redact);
  if (value && typeof value === 'object') {
    // Room options arrive as { option: 'password', value: '...' }.
    const { name, option, key } = value as Record<string, unknown>;
    const secretValue = [name, option, key].some((n) => typeof n === 'string' && SECRET.test(n));
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, SECRET.test(k) || (secretValue && k === 'value') ? '[hidden]' : redact(v)]));
  }
  return typeof value === 'string' && value.length > 500 ? `${value.slice(0, 500)}…` : value;
}

/** Append-only record of every change made through this tool, one JSON object per line. */
export class Audit {
  readonly #file: string;

  constructor(dataDir: string) {
    this.#file = path.join(dataDir, 'audit.jsonl');
  }

  async add(entry: Omit<AuditEntry, 'time'>): Promise<void> {
    await fs.mkdir(path.dirname(this.#file), { recursive: true });
    const line = { time: new Date().toISOString(), ...entry, details: redact(entry.details) };
    await fs.appendFile(this.#file, `${JSON.stringify(line)}\n`, { mode: 0o600 });
  }

  async latest(limit: number): Promise<AuditEntry[]> {
    const { lines } = await tail(this.#file, 4 * 1024 * 1024);
    return lines.slice(-limit).reverse().map((l) => JSON.parse(l) as AuditEntry);
  }
}

/** Reads whole lines from the last `bytes` of a file. A missing file is empty. */
export async function tail(file: string, bytes: number): Promise<{ lines: string[]; size: number }> {
  let handle: fs.FileHandle;
  try {
    handle = await fs.open(file, 'r');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return { lines: [], size: 0 };
    throw err;
  }
  try {
    const { size } = await handle.stat();
    const start = Math.max(0, size - bytes);
    const buffer = Buffer.alloc(size - start);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, start);
    const lines = buffer.toString('utf8', 0, bytesRead).split('\n');
    if (start > 0) lines.shift();
    if (lines.at(-1) === '') lines.pop();
    return { lines, size };
  } finally {
    await handle.close();
  }
}
