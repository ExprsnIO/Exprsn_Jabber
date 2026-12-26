import { randomBytes } from 'node:crypto';
import type { Credentials } from './ejabberd.ts';

export interface Session extends Credentials {
  id: string;
  /** Commands ejabberd lets this account run, or null when the server is too old to say. */
  allowed: Set<string> | null;
  created: number;
  seen: number;
}

const MAX_AGE = 12 * 60 * 60 * 1000;

/** Sessions live in memory only, so passwords never touch the disk. */
export class Sessions {
  readonly #map = new Map<string, Session>();
  readonly #idle: number;

  constructor(idleMinutes: number) {
    this.#idle = idleMinutes * 60 * 1000;
  }

  create(who: Credentials, allowed: Set<string> | null): Session {
    this.#sweep();
    const now = Date.now();
    const session = { ...who, id: randomBytes(32).toString('base64url'), allowed, created: now, seen: now };
    this.#map.set(session.id, session);
    return session;
  }

  /** `touch: false` is for background polling, which must not keep a session alive. */
  get(id: string | undefined, touch = true): Session | undefined {
    const s = id ? this.#map.get(id) : undefined;
    if (!s) return undefined;
    if (this.#expired(s)) {
      this.#map.delete(s.id);
      return undefined;
    }
    if (touch) s.seen = Date.now();
    return s;
  }

  delete(id: string): void {
    this.#map.delete(id);
  }

  /** After a password change, sessions holding the old one can no longer work. */
  updatePassword(jid: string, password: string): void {
    for (const s of this.#map.values()) if (s.jid === jid) s.password = password;
  }

  #expired(s: Session): boolean {
    const now = Date.now();
    return now - s.seen > this.#idle || now - s.created > MAX_AGE;
  }

  #sweep(): void {
    for (const s of this.#map.values()) if (this.#expired(s)) this.#map.delete(s.id);
  }
}
