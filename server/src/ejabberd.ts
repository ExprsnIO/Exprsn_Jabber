import type { Catalog } from './catalog.ts';
import { AppError } from './errors.ts';

export interface Credentials {
  jid: string;
  password: string;
}

/** Client for ejabberd's mod_http_api. Every call runs as the signed-in administrator. */
export class Ejabberd {
  readonly #url: string;
  readonly #timeout: number;
  readonly #catalog: Catalog;

  constructor(url: string, timeoutMs: number, catalog: Catalog) {
    this.#url = url;
    this.#timeout = timeoutMs;
    this.#catalog = catalog;
  }

  async call(name: string, args: Record<string, unknown>, who?: Credentials): Promise<unknown> {
    if (!/^[a-z][a-z0-9_]*$/.test(name)) throw new AppError(400, 'bad_command', 'That is not a valid command name.');
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (who) headers.authorization = `Basic ${Buffer.from(`${who.jid}:${who.password}`).toString('base64')}`;

    let status: number;
    let text: string;
    try {
      const res = await fetch(`${this.#url}/${name}/v${this.#catalog.apiVersion}`, {
        method: 'POST',
        headers,
        body: JSON.stringify(args),
        signal: AbortSignal.timeout(this.#timeout),
        redirect: 'error',
      });
      status = res.status;
      text = await res.text();
    } catch (err) {
      if ((err as Error).name === 'TimeoutError') {
        throw new AppError(504, 'timeout', 'ejabberd took too long to answer. The command may still be running.');
      }
      throw new AppError(502, 'unreachable', 'Could not reach the ejabberd API. Check that ejabberd is running and that EJABBERD_API_URL is right.');
    }

    let body: unknown;
    try {
      body = text === '' ? null : JSON.parse(text);
    } catch {
      if (status < 400) throw new AppError(502, 'bad_response', 'ejabberd sent an answer that is not JSON. Is EJABBERD_API_URL pointing at mod_http_api?');
      body = null;
    }
    if (status >= 400) throw toError(status, body);

    // Commands with a plain result code answer 200 even when they failed.
    const info = this.#catalog.command(name);
    if (info?.result.type === 'rescode' && info.risk !== 'read' && body !== 0) {
      throw new AppError(422, 'command_failed', `ejabberd reported that ${name} failed. The server log may say why.`);
    }
    return body;
  }
}

function toError(status: number, body: unknown): AppError {
  const e = body as { code?: number; message?: string } | string | null;
  const message = typeof e === 'string' ? e : e?.message;
  const code = typeof e === 'object' ? e?.code : undefined;
  // 401/403 are about ejabberd's view of the caller, not about our own session.
  if (code === 32 || code === 31) {
    return new AppError(403, 'not_allowed', "ejabberd's api_permissions do not let this account run that command.");
  }
  if (status === 401) return new AppError(403, 'unauthorized', message ?? 'ejabberd refused these credentials.');
  if (status === 404) return new AppError(404, 'not_found', message ? sentence(message) : 'Not found.');
  return new AppError(status >= 500 ? 502 : 422, 'command_failed', message ? sentence(message) : `ejabberd answered with status ${status}.`);
}

const sentence = (s: string) => s.replace(/^[a-z]/, (c) => c.toUpperCase()).replace(/_/g, (m, i: number) => (/\s/.test(s) ? m : i ? ' ' : m));
