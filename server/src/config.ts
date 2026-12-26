import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { AppError } from './errors.ts';
import { parseConfig, setValue, type Path } from './yamledit.ts';

const KEEP_BACKUPS = 50;
const BACKUP = /^ejabberd-\d{8}T\d{9}Z\.yml$/;

export interface ConfigFile {
  path: string;
  text: string;
  /** Changes whenever the file does; send it back to prove you edited the latest copy. */
  etag: string;
  values: Record<string, unknown>;
  parseError?: string;
}

export interface Change {
  path: Path;
  /** Leave out to remove the entry. */
  value?: unknown;
}

/** Reads and changes ejabberd.yml. ejabberd itself checks every change. */
export class ConfigStore {
  readonly #path: string;
  readonly #backups: string;
  #queue: Promise<unknown> = Promise.resolve();

  constructor(configPath: string, dataDir: string) {
    this.#path = configPath;
    this.#backups = path.join(dataDir, 'backups');
  }

  async read(): Promise<ConfigFile> {
    let text: string;
    try {
      text = await fs.readFile(this.#path, 'utf8');
    } catch (err) {
      throw fileError(err, 'read', this.#path);
    }
    const base = { path: this.#path, text, etag: createHash('sha256').update(text).digest('hex') };
    try {
      return { ...base, values: (parseConfig(text).toJS() ?? {}) as Record<string, unknown> };
    } catch (err) {
      return { ...base, values: {}, parseError: (err as Error).message };
    }
  }

  replace(text: string, etag: string, reload: () => Promise<unknown>): Promise<ConfigFile> {
    return this.#change(etag, () => text, reload);
  }

  /** Applies several changes as one: either ejabberd accepts them all or none is kept. */
  set(changes: Change[], etag: string, reload: () => Promise<unknown>): Promise<ConfigFile> {
    return this.#change(etag, (old) => changes.reduce((text, c) => setValue(text, c.path, c.value), old), reload);
  }

  async backups(): Promise<{ id: string; size: number; time: string }[]> {
    const names = (await fs.readdir(this.#backups).catch(() => [])).filter((n) => BACKUP.test(n)).sort().reverse();
    return Promise.all(names.map(async (id) => {
      const s = await fs.stat(path.join(this.#backups, id));
      return { id, size: s.size, time: s.mtime.toISOString() };
    }));
  }

  async backup(id: string): Promise<string> {
    if (!BACKUP.test(id)) throw new AppError(404, 'not_found', 'There is no such backup.');
    return fs.readFile(path.join(this.#backups, id), 'utf8').catch(() => {
      throw new AppError(404, 'not_found', 'There is no such backup.');
    });
  }

  /** One change at a time: back up, write, ask ejabberd to load it, undo if it refuses. */
  #change(etag: string, edit: (old: string) => string, reload: () => Promise<unknown>): Promise<ConfigFile> {
    const run = this.#queue.then(async () => {
      const current = await this.read();
      if (current.etag !== etag) {
        throw new AppError(409, 'changed', 'The configuration file changed since you opened it. Load it again and redo your change.');
      }
      const next = edit(current.text);
      parseConfig(next);
      if (next === current.text) return current;
      await this.#saveBackup(current.text);
      try {
        // Written in place, so the file keeps its owner, mode and bind mount.
        await fs.writeFile(this.#path, next);
      } catch (err) {
        await fs.writeFile(this.#path, current.text).catch(() => {});
        throw fileError(err, 'write', this.#path);
      }
      try {
        await reload();
      } catch (err) {
        await fs.writeFile(this.#path, current.text);
        await reload().catch(() => {});
        const e = err as AppError;
        throw new AppError(e.status ?? 500, e.code ?? 'reload_failed', `Nothing was changed. ${e.message}`);
      }
      return this.read();
    });
    this.#queue = run.catch(() => {});
    return run;
  }

  async #saveBackup(text: string): Promise<void> {
    await fs.mkdir(this.#backups, { recursive: true, mode: 0o700 });
    const id = `ejabberd-${new Date().toISOString().replace(/[-:.]/g, '')}.yml`;
    await fs.writeFile(path.join(this.#backups, id), text, { mode: 0o600 });
    const old = (await fs.readdir(this.#backups)).filter((n) => BACKUP.test(n)).sort().slice(0, -KEEP_BACKUPS);
    await Promise.all(old.map((n) => fs.rm(path.join(this.#backups, n), { force: true })));
  }
}

function fileError(err: unknown, verb: string, file: string): AppError {
  const code = (err as NodeJS.ErrnoException).code;
  const why = code === 'ENOENT' ? 'it does not exist' : code === 'EACCES' || code === 'EPERM' || code === 'EROFS' ? 'this tool does not have permission' : String(code);
  return new AppError(500, 'config_file', `Could not ${verb} ${file}: ${why}.`);
}
