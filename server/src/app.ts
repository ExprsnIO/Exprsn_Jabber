import fs from 'node:fs';
import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import serveStatic from '@fastify/static';
import Fastify, { type FastifyInstance, type FastifyRequest } from 'fastify';
import { Audit, tail } from './audit.ts';
import { Catalog } from './catalog.ts';
import { ConfigStore, type Change } from './config.ts';
import { Ejabberd, type Credentials } from './ejabberd.ts';
import type { Settings } from './env.ts';
import { AppError } from './errors.ts';
import { Sessions, type Session } from './session.ts';

declare module 'fastify' {
  interface FastifyRequest {
    session: Session;
  }
}

const COOKIE = 'exprsn_jabber';
const NAME = { type: 'string', pattern: '^[a-z][a-z0-9_]*$', maxLength: 100 } as const;
const ETAG = { type: 'string', pattern: '^[0-9a-f]{64}$' } as const;

export async function buildApp(settings: Settings, opts: { logger?: boolean } = {}): Promise<FastifyInstance> {
  const app = Fastify({
    logger: opts.logger ? { redact: ['req.headers.cookie', 'req.headers.authorization'] } : false,
    trustProxy: settings.trustProxy,
    bodyLimit: 4 * 1024 * 1024,
    // Arguments are passed to ejabberd as they are, never converted.
    ajv: { customOptions: { coerceTypes: false, removeAdditional: false } },
  });
  const catalog = new Catalog(settings.catalogPath);
  const ejabberd = new Ejabberd(settings.apiUrl, settings.apiTimeoutMs, catalog);
  const sessions = new Sessions(settings.idleMinutes);
  const audit = new Audit(settings.dataDir);
  const config = settings.configPath ? new ConfigStore(settings.configPath, settings.dataDir) : undefined;

  await app.register(cookie);
  await app.register(rateLimit, { global: false });

  app.addHook('onSend', async (req, reply) => {
    reply.headers({
      'content-security-policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
      'x-content-type-options': 'nosniff',
      'x-frame-options': 'DENY',
      'referrer-policy': 'no-referrer',
    });
    if (req.url.startsWith('/api/') && !reply.hasHeader('cache-control')) reply.header('cache-control', 'no-store');
  });

  app.setErrorHandler((err: Error & { statusCode?: number; validation?: unknown }, req, reply) => {
    if (err instanceof AppError) return reply.code(err.status).send({ code: err.code, message: err.message });
    if (err.validation) return reply.code(400).send({ code: 'bad_request', message: err.message });
    if (err.statusCode === 429) return reply.code(429).send({ code: 'slow_down', message: 'Too many attempts. Wait a minute and try again.' });
    if (err.statusCode && err.statusCode < 500) return reply.code(err.statusCode).send({ code: 'bad_request', message: err.message });
    req.log.error(err);
    return reply.code(500).send({ code: 'internal', message: 'Something went wrong in the admin tool. Its log has the details.' });
  });

  // Browsers cannot add this header to a cross-site request without asking first.
  app.addHook('onRequest', async (req) => {
    if (req.url.startsWith('/api/') && req.method !== 'GET' && req.method !== 'HEAD' && req.headers['x-exprsn'] !== '1') {
      throw new AppError(403, 'csrf', 'This request did not come from the admin tool.');
    }
  });

  app.get('/healthz', { logLevel: 'warn' }, async () => ({ ok: true }));

  const describe = (s: Session) => ({
    jid: s.jid,
    allowed: s.allowed ? [...s.allowed].sort() : null,
    configEnabled: !!config && mayConfigure(s),
    configMissing: !config,
    logsEnabled: !!settings.logPath && mayConfigure(s),
    catalogVersion: catalog.ejabberd,
  });

  app.post<{ Body: Credentials }>('/api/login', {
    config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
    schema: {
      body: {
        type: 'object',
        required: ['jid', 'password'],
        additionalProperties: false,
        properties: {
          jid: { type: 'string', pattern: '^[^\\s@/:]+@[^\\s@/:]+$', maxLength: 2048 },
          password: { type: 'string', minLength: 1, maxLength: 1024 },
        },
      },
    },
  }, async (req, reply) => {
    const who = { jid: req.body.jid.toLowerCase(), password: req.body.password };
    try {
      const allowed = await signIn(who);
      const session = sessions.create(who, allowed);
      reply.setCookie(COOKIE, session.id, { path: '/', httpOnly: true, sameSite: 'strict', secure: req.protocol === 'https' });
      await audit.add({ jid: who.jid, ip: req.ip, action: 'sign in', ok: true });
      return describe(session);
    } catch (err) {
      await audit.add({ jid: who.jid, ip: req.ip, action: 'sign in', ok: false, error: (err as Error).message });
      throw err;
    }
  });

  async function signIn(who: Credentials): Promise<Set<string> | null> {
    const listed = settings.adminJids.includes(who.jid);
    let allowed: Set<string> | null;
    try {
      allowed = new Set(await ejabberd.call('commands_allowed', {}, who) as string[]);
    } catch (err) {
      const e = err as AppError;
      if (e.code === 'unauthorized') throw new AppError(401, 'bad_login', 'That address and password do not match an account on this server.');
      if (e.code !== 'not_found' && e.code !== 'command_failed') throw err;
      // Before 26.12 ejabberd cannot say what an account may do.
      if (!listed) throw new AppError(403, 'not_admin', 'This ejabberd version cannot confirm administrators itself. Add the account to ADMIN_JIDS first.');
      await ejabberd.call('status', {}, who);
      return null;
    }
    if (settings.adminJids.length > 0) {
      if (!listed) throw new AppError(403, 'not_admin', 'This account is not on the list of administrators (ADMIN_JIDS).');
    } else {
      // Whatever a caller with no password may do does not make anyone an administrator.
      const anyone = new Set(await ejabberd.call('commands_allowed', {}).catch(() => []) as string[]);
      if (![...allowed].some((c) => !anyone.has(c))) {
        throw new AppError(403, 'not_admin', "This account has no administrator rights in ejabberd's api_permissions.");
      }
    }
    return allowed;
  }

  const mayConfigure = (s: Session) => s.allowed === null || (s.allowed.has('reload_config') && s.allowed.has('dump_config'));

  await app.register(async (api) => {
    api.addHook('onRequest', async (req) => {
      const s = sessions.get(req.cookies[COOKIE], req.headers['x-background'] !== '1');
      if (!s) throw new AppError(401, 'signed_out', 'Sign in to continue.');
      req.session = s;
    });

    /** Runs a change and records how it went. */
    async function recorded<T>(req: FastifyRequest, action: string, details: unknown, run: () => Promise<T>): Promise<T> {
      const base = { jid: req.session.jid, ip: req.ip, action, details };
      try {
        const result = await run();
        await audit.add({ ...base, ok: true });
        return result;
      } catch (err) {
        await audit.add({ ...base, ok: false, error: (err as Error).message });
        throw err;
      }
    }

    // Turning modules on and off changes which commands exist, so ask again.
    api.get('/session', async (req) => {
      const s = req.session;
      if (s.allowed) {
        try {
          s.allowed = new Set(await ejabberd.call('commands_allowed', {}, s) as string[]);
        } catch (err) {
          if ((err as AppError).code === 'unauthorized') {
            sessions.delete(s.id);
            throw new AppError(401, 'signed_out', 'Your password changed or the account is gone. Sign in again.');
          }
        }
      }
      return describe(s);
    });

    api.post('/logout', async (req, reply) => {
      sessions.delete(req.session.id);
      reply.clearCookie(COOKIE, { path: '/' });
      return { ok: true };
    });

    api.get('/catalog', async (_req, reply) => reply.header('cache-control', 'private, max-age=3600').type('application/json').send(catalog.json));

    api.post<{ Params: { name: string }; Body: Record<string, unknown> }>('/commands/:name', {
      schema: { params: { type: 'object', properties: { name: NAME } }, body: { type: 'object' } },
    }, async (req) => {
      const { name } = req.params;
      const args = req.body;
      const run = () => ejabberd.call(name, args, req.session);
      if (catalog.command(name)?.risk === 'read') return { result: await run() };
      const result = await recorded(req, name, args, run);
      if (name === 'change_password' && typeof args.newpass === 'string') {
        sessions.updatePassword(`${args.user}@${args.host}`.toLowerCase(), args.newpass);
      }
      return { result };
    });

    api.get<{ Querystring: { limit: number } }>('/audit', {
      schema: { querystring: { type: 'object', properties: { limit: { type: 'string', pattern: '^\\d{1,4}$' } } } },
    }, async (req) => ({ entries: await audit.latest(Number(req.query.limit ?? 500)) }));

    // --- configuration file -------------------------------------------------
    const store = (req: FastifyRequest): ConfigStore => {
      if (!config) throw new AppError(404, 'no_config', 'Set EJABBERD_CONFIG_PATH to change the configuration from here.');
      if (!mayConfigure(req.session)) throw new AppError(403, 'not_allowed', 'This account may not change the ejabberd configuration.');
      return config;
    };
    const reload = (req: FastifyRequest) => () => ejabberd.call('reload_config', {}, req.session);

    api.get('/config', async (req) => store(req).read());

    api.put<{ Body: { text: string; etag: string } }>('/config', {
      schema: { body: { type: 'object', required: ['text', 'etag'], properties: { text: { type: 'string', minLength: 1 }, etag: ETAG } } },
    }, async (req) => {
      const s = store(req);
      return recorded(req, 'edit configuration file', undefined, () => s.replace(req.body.text, req.body.etag, reload(req)));
    });

    api.put<{ Body: { changes: Change[]; etag: string } }>('/config/values', {
      schema: {
        body: {
          type: 'object',
          required: ['changes', 'etag'],
          properties: {
            changes: {
              type: 'array',
              minItems: 1,
              maxItems: 200,
              items: {
                type: 'object',
                required: ['path'],
                additionalProperties: false,
                properties: {
                  path: { type: 'array', minItems: 1, maxItems: 8, items: { type: 'string', minLength: 1, maxLength: 1024 } },
                  value: {},
                },
              },
            },
            etag: ETAG,
          },
        },
      },
    }, async (req) => {
      const s = store(req);
      const { changes, etag } = req.body;
      const label = (c: Change) => `${c.value === undefined ? 'remove' : 'set'} ${c.path.join(' › ')}`;
      // Each value stays under its option's name so the audit log can mask secrets.
      const details = Object.fromEntries(changes.filter((c) => c.value !== undefined).map((c) => [c.path.at(-1)!, c.value]));
      return recorded(req, changes.map(label).join(', '), details, () => s.set(changes, etag, reload(req)));
    });

    api.get('/config/backups', async (req) => ({ backups: await store(req).backups() }));

    api.get<{ Params: { id: string } }>('/config/backups/:id', async (req) => ({ text: await store(req).backup(req.params.id) }));

    // --- server log ---------------------------------------------------------
    api.get('/logs', async (req) => {
      if (!settings.logPath) throw new AppError(404, 'no_log', 'Set EJABBERD_LOG_PATH to read the server log from here.');
      if (!mayConfigure(req.session)) throw new AppError(403, 'not_allowed', 'This account may not read the server log.');
      return tail(settings.logPath, 512 * 1024).catch((err: NodeJS.ErrnoException) => {
        throw new AppError(500, 'log_file', `Could not read ${settings.logPath} (${err.code}).`);
      });
    });

    api.all('/*', async () => {
      throw new AppError(404, 'not_found', 'There is no such address.');
    });
  }, { prefix: '/api' });

  if (fs.existsSync(settings.webDir)) {
    await app.register(serveStatic, {
      root: settings.webDir,
      setHeaders: (reply, file) => {
        reply.header('cache-control', /[\\/]assets[\\/]/.test(file) ? 'public, max-age=31536000, immutable' : 'no-cache');
      },
    });
    app.setNotFoundHandler((req, reply) => (req.method === 'GET' ? reply.sendFile('index.html') : reply.code(404).send({ code: 'not_found', message: 'Not found.' })));
  }
  return app;
}
