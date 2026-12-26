import fs from 'node:fs/promises';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { buildApp } from '../src/app.ts';
import { loadSettings } from '../src/env.ts';

/** A stand-in for mod_http_api that knows two accounts and a handful of commands. */
let fake: http.Server;
let calls: { name: string; args: Record<string, unknown>; jid?: string }[];
let answers: Record<string, [number, unknown]>;
let anonymous: string[];
let app: FastifyInstance;
let dir: string;
let configPath: string;

const ADMIN = ['commands_allowed', 'dump_config', 'register', 'registered_users', 'reload_config', 'change_password', 'set_loglevel', 'status'];
const passwords: Record<string, string> = {};

beforeEach(async () => {
  calls = [];
  answers = {};
  anonymous = ['status'];
  Object.assign(passwords, { 'admin@localhost': 'pw', 'alice@localhost': 'pw' });
  fake = http.createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    const [, , name = '', version] = req.url!.split('/');
    const [jid, password] = Buffer.from((req.headers.authorization ?? '').replace('Basic ', ''), 'base64').toString().split(/:(.*)/);
    const send = (status: number, data: unknown) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(data));
    expect(version).toBe('v4');
    if (jid && passwords[jid] !== password) return send(401, { status: 'error', code: 10, message: 'You are not authorized to call this command.' });
    calls.push({ name, args: JSON.parse(body), ...(jid ? { jid } : {}) });
    if (answers[name]) return send(...answers[name]);
    if (name === 'commands_allowed') return send(200, jid === 'admin@localhost' ? ADMIN : anonymous);
    return send(200, 0);
  });
  await new Promise<void>((r) => fake.listen(0, '127.0.0.1', r));
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'exprsn-'));
  configPath = path.join(dir, 'ejabberd.yml');
  await fs.copyFile(new URL('./ejabberd.yml', import.meta.url), configPath);
  app = await start();
});

afterEach(async () => {
  await app.close();
  fake.closeAllConnections();
  await new Promise((r) => fake.close(r));
  await fs.rm(dir, { recursive: true });
});

const start = (env: Record<string, string> = {}) => buildApp(loadSettings({
  EJABBERD_API_URL: `http://127.0.0.1:${(fake.address() as AddressInfo).port}/api`,
  EJABBERD_CONFIG_PATH: configPath, DATA_DIR: path.join(dir, 'data'), ...env,
}));

const headers = { 'x-exprsn': '1' };
async function login(jid = 'admin@localhost', password = 'pw') {
  const res = await app.inject({ method: 'POST', url: '/api/login', headers, payload: { jid, password } });
  const cookie = res.cookies[0];
  return { res, as: { headers, cookies: cookie ? { [cookie.name]: cookie.value } : {} } };
}
const auditText = () => fs.readFile(path.join(dir, 'data/audit.jsonl'), 'utf8');

test('signs an administrator in with a locked-down cookie', async () => {
  const { res, as } = await login();
  expect(res.statusCode).toBe(200);
  expect(res.json()).toMatchObject({ jid: 'admin@localhost', configEnabled: true, logsEnabled: false });
  expect(res.cookies[0]).toMatchObject({ httpOnly: true, sameSite: 'Strict' });
  expect((await app.inject({ url: '/api/session', ...as })).statusCode).toBe(200);
});

test('refuses wrong passwords, ordinary accounts and missing sessions', async () => {
  expect((await login('admin@localhost', 'nope')).res.statusCode).toBe(401);
  const alice = (await login('alice@localhost')).res;
  expect([alice.statusCode, alice.json().code]).toEqual([403, 'not_admin']);
  expect((await app.inject({ url: '/api/config' })).statusCode).toBe(401);
});

test('an ordinary account gets no rights from a server that trusts our IP address', async () => {
  anonymous = ADMIN;
  expect((await login('alice@localhost')).res.json().code).toBe('not_admin');
});

test('ADMIN_JIDS limits who may sign in', async () => {
  await app.close();
  app = await start({ ADMIN_JIDS: 'boss@localhost' });
  expect((await login()).res.json().code).toBe('not_admin');
});

test('servers that cannot list commands need ADMIN_JIDS', async () => {
  answers.commands_allowed = [404, { status: 'error', code: 40, message: 'Endpoint not found.' }];
  expect((await login()).res.statusCode).toBe(403);
  await app.close();
  app = await start({ ADMIN_JIDS: 'Admin@localhost' });
  expect((await login()).res.json()).toMatchObject({ allowed: null });
});

test('rejects changes without the anti-forgery header', async () => {
  const { as } = await login();
  const res = await app.inject({ method: 'POST', url: '/api/commands/register', cookies: as.cookies, payload: {} });
  expect(res.json().code).toBe('csrf');
  expect(calls.some((c) => c.name === 'register')).toBe(false);
});

test('runs commands as the signed-in account and records changes without secrets', async () => {
  const { as } = await login();
  await app.inject({ method: 'POST', url: '/api/commands/register', ...as, payload: { user: 'bob', host: 'localhost', password: 'hunter2' } });
  await app.inject({ method: 'POST', url: '/api/commands/registered_users', ...as, payload: { host: 'localhost' } });
  expect(calls.find((c) => c.name === 'register')).toEqual({ name: 'register', jid: 'admin@localhost', args: { user: 'bob', host: 'localhost', password: 'hunter2' } });
  await app.inject({ method: 'POST', url: '/api/commands/change_room_option', ...as, payload: { room: 'r', service: 's', option: 'password', value: 'hunter2' } });
  const log = await auditText();
  expect(log).toContain('"bob"');
  expect(log).not.toContain('hunter2');
  expect(log).not.toContain('registered_users');
});

test('reports a failing result code as an error', async () => {
  answers.set_loglevel = [200, 1];
  const { as } = await login();
  const res = await app.inject({ method: 'POST', url: '/api/commands/set_loglevel', ...as, payload: { loglevel: 'info' } });
  expect([res.statusCode, res.json().code]).toEqual([422, 'command_failed']);
});

test('refuses command names that could change the request address', async () => {
  const { as } = await login();
  const res = await app.inject({ method: 'POST', url: '/api/commands/..%2Fadmin', ...as, payload: {} });
  expect(res.statusCode).toBe(400);
});

test('stays signed in after changing its own password', async () => {
  const { as } = await login();
  passwords['admin@localhost'] = 'pw';
  await app.inject({ method: 'POST', url: '/api/commands/change_password', ...as, payload: { user: 'admin', host: 'localhost', newpass: 'new' } });
  passwords['admin@localhost'] = 'new';
  expect((await app.inject({ url: '/api/session', ...as })).statusCode).toBe(200);
  passwords['admin@localhost'] = 'changed elsewhere';
  expect((await app.inject({ url: '/api/session', ...as })).statusCode).toBe(401);
});

test('saves a module option, reloads ejabberd and keeps a backup', async () => {
  const { as } = await login();
  const before = (await app.inject({ url: '/api/config', ...as })).json();
  const res = await app.inject({ method: 'PUT', url: '/api/config/values', ...as, payload: { etag: before.etag, changes: [{ path: ['modules', 'mod_ping'], value: { send_pings: true } }] } });
  expect(res.json().values.modules.mod_ping).toEqual({ send_pings: true });
  expect(calls.at(-1)?.name).toBe('reload_config');
  const { backups } = (await app.inject({ url: '/api/config/backups', ...as })).json();
  expect((await app.inject({ url: `/api/config/backups/${backups[0].id}`, ...as })).json().text).toBe(before.text);
  const stale = await app.inject({ method: 'PUT', url: '/api/config', ...as, payload: { etag: before.etag, text: 'hosts: [a]' } });
  expect(stale.statusCode).toBe(409);
});

test('puts the file back when ejabberd refuses it', async () => {
  const { as } = await login();
  const before = (await app.inject({ url: '/api/config', ...as })).json();
  answers.reload_config = [400, 'Invalid value of option modules'];
  const res = await app.inject({ method: 'PUT', url: '/api/config', ...as, payload: { etag: before.etag, text: 'modules: 5\n' } });
  expect(res.statusCode).toBe(422);
  expect(res.json().message).toContain('Invalid value of option modules');
  expect(await fs.readFile(configPath, 'utf8')).toBe(before.text);
});

test('masks secrets in configuration changes', async () => {
  const { as } = await login();
  const { etag } = (await app.inject({ url: '/api/config', ...as })).json();
  await app.inject({ method: 'PUT', url: '/api/config/values', ...as, payload: { etag, changes: [{ path: ['sql_password'], value: 'hunter2' }, { path: ['host_config'], value: { a: { ldap_password: 'hunter3' } } }] } });
  expect(await fs.readFile(configPath, 'utf8')).toContain('hunter2');
  expect(await auditText()).not.toMatch(/hunter[23]/);
});
