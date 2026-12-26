import { type FormEvent, type ReactNode, createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useCan, useCatalog } from './api.ts';

// --- text -------------------------------------------------------------------

/** Renders the catalog's tiny markup: `code`, **bold** and [links](url). */
export function Markup({ text }: { text: string }) {
  const parts = text.split(/(`[^`]+`|\*\*[^*]+\*\*|\[[^\]]+\]\(https?:[^)\s]+\)|https?:\/\/[^\s)]+[^\s).,])/g);
  return (
    <>
      {parts.map((p, i) => {
        if (i % 2 === 0) return p;
        if (p.startsWith('`')) return <code key={i}>{p.slice(1, -1)}</code>;
        if (p.startsWith('**')) return <strong key={i}>{p.slice(2, -2)}</strong>;
        const m = /^\[([^\]]+)\]\((.+)\)$/.exec(p);
        return <a key={i} href={m ? m[2] : p} target="_blank" rel="noreferrer">{m ? m[1] : p}</a>;
      })}
    </>
  );
}

export function duration(seconds: number): string {
  if (seconds < 60) return `${Math.floor(seconds)} s`;
  const units: [number, string][] = [[86400, 'd'], [3600, 'h'], [60, 'min']];
  const out: string[] = [];
  let rest = seconds;
  for (const [n, label] of units) {
    if (rest >= n) out.push(`${Math.floor(rest / n)} ${label}`);
    rest %= n;
  }
  return out.slice(0, 2).join(' ');
}

export const when = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
};

export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

// --- layout -----------------------------------------------------------------

export function Page({ title, intro, actions, back, children }: {
  title: ReactNode; intro?: ReactNode; actions?: ReactNode; back?: { to: string; label: string }; children: ReactNode;
}) {
  useEffect(() => {
    if (typeof title === 'string') document.title = `${title} · Exprsn Jabber`;
  }, [title]);
  return (
    <>
      {back && <Link className="back" to={back.to}>← {back.label}</Link>}
      <header className="page-head">
        <div>
          <h1>{title}</h1>
          {intro && <p className="intro">{intro}</p>}
        </div>
        {actions && <div className="actions">{actions}</div>}
      </header>
      {children}
    </>
  );
}

export function Section({ title, actions, children }: { title: string; actions?: ReactNode; children: ReactNode }) {
  return (
    <section className="section">
      <div className="section-head">
        <h2>{title}</h2>
        {actions && <div className="actions">{actions}</div>}
      </div>
      {children}
    </section>
  );
}

export function Notice({ tone = 'info', children }: { tone?: 'info' | 'warn' | 'error' | 'ok'; children: ReactNode }) {
  return <div className={`notice ${tone}`} role={tone === 'error' ? 'alert' : undefined}>{children}</div>;
}

export const ErrorNotice = ({ error }: { error: unknown }) => (error ? <Notice tone="error">{(error as Error).message}</Notice> : null);

export const Badge = ({ tone, children }: { tone?: 'ok' | 'warn' | 'bad' | 'dim'; children: ReactNode }) => <span className={`badge ${tone ?? ''}`}>{children}</span>;

export const Loading = () => <p className="dim" role="status">Loading…</p>;

/** Shows its children only when ejabberd offers the command, and says how to get it when not. */
export function Needs({ command, children }: { command: string; children: ReactNode }) {
  const can = useCan();
  const info = useCatalog().commands.find((c) => c.name === command);
  if (can(command)) return children;
  const mod = info?.module.startsWith('mod_') ? info.module : undefined;
  return (
    <Notice tone="warn">
      This page uses the <code>{command}</code> command, which this account cannot run now.{' '}
      {mod ? <>Turn on <Link to={`/modules/${mod}`}>{mod}</Link>, or allow the command</> : 'Allow it'} in ejabberd's <code>api_permissions</code>.
    </Notice>
  );
}

// --- controls ---------------------------------------------------------------

export function Button({ kind = 'plain', busy, ...props }: { kind?: 'plain' | 'primary' | 'danger' | 'quiet'; busy?: boolean } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" {...props} className={`btn ${kind} ${props.className ?? ''}`} disabled={props.disabled || busy} aria-busy={busy || undefined} />;
}

export function Field({ label, hint, children }: { label: ReactNode; hint?: ReactNode; children: (id: string, hintId?: string) => ReactNode }) {
  const id = useId();
  const hintId = hint ? `${id}-hint` : undefined;
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children(id, hintId)}
      {hint && <p id={hintId} className="hint">{hint}</p>}
    </div>
  );
}

export function TextField({ label, hint, value, onChange, ...rest }: {
  label: ReactNode; hint?: ReactNode; value: string; onChange: (v: string) => void;
} & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value'>) {
  return (
    <Field label={label} hint={hint}>
      {(id, hintId) => <input id={id} aria-describedby={hintId} value={value} onChange={(e) => onChange(e.target.value)} {...rest} />}
    </Field>
  );
}

export function SelectField({ label, hint, value, onChange, options }: {
  label: ReactNode; hint?: ReactNode; value: string; onChange: (v: string) => void; options: (string | { value: string; label: string })[];
}) {
  return (
    <Field label={label} hint={hint}>
      {(id, hintId) => (
        <select id={id} aria-describedby={hintId} value={value} onChange={(e) => onChange(e.target.value)}>
          {options.map((o) => (typeof o === 'string' ? <option key={o}>{o}</option> : <option key={o.value} value={o.value}>{o.label}</option>))}
        </select>
      )}
    </Field>
  );
}

export function Tabs({ tabs, value, onChange }: { tabs: { id: string; label: string }[]; value: string; onChange: (id: string) => void }) {
  return (
    <div className="tabs">
      {tabs.map((t) => (
        <button key={t.id} type="button" aria-pressed={t.id === value} onClick={() => onChange(t.id)}>{t.label}</button>
      ))}
    </div>
  );
}

// --- dialogs ----------------------------------------------------------------

export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const d = ref.current!;
    if (!d.open) d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog ref={ref} aria-labelledby={titleId} onCancel={(e) => { e.preventDefault(); onClose(); }}>
      <h2 id={titleId}>{title}</h2>
      {children}
    </dialog>
  );
}

/** A form in a dialog. Stays open and shows the message when saving fails. */
export function FormDialog({ title, submit, danger, disabled, onSubmit, onClose, children }: {
  title: string; submit: string; danger?: boolean; disabled?: boolean; onSubmit: () => Promise<unknown>; onClose: () => void; children: ReactNode;
}) {
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const send = async (e: FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setBusy(true);
    setError(undefined);
    try {
      await onSubmit();
      onClose();
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  };
  return (
    <Dialog title={title} onClose={onClose}>
      <form onSubmit={send}>
        {children}
        <ErrorNotice error={error} />
        <div className="dialog-foot">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" kind={danger ? 'danger' : 'primary'} busy={busy} disabled={disabled}>{submit}</Button>
        </div>
      </form>
    </Dialog>
  );
}

interface Ask {
  title: string;
  body: ReactNode;
  action: string;
  /** Must be typed before the button works, for changes that cannot be undone. */
  type?: string;
  run: () => Promise<unknown>;
  done?: string;
}
const Feedback = createContext<{ toast: (text: string, tone?: 'ok' | 'error') => void; ask: (a: Ask) => void } | null>(null);
export const useFeedback = () => useContext(Feedback)!;

export function FeedbackProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<{ id: number; text: string; tone: string }[]>([]);
  const [asking, setAsking] = useState<Ask | null>(null);
  const [typed, setTyped] = useState('');
  const next = useRef(0);
  const toast = useCallback((text: string, tone: 'ok' | 'error' = 'ok') => {
    const id = ++next.current;
    setToasts((t) => [...t.slice(-3), { id, text, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), tone === 'error' ? 10_000 : 4_000);
  }, []);
  const ask = useCallback((a: Ask) => { setTyped(''); setAsking(a); }, []);
  const value = useMemo(() => ({ toast, ask }), [toast, ask]);
  return (
    <Feedback.Provider value={value}>
      {children}
      {asking && (
        <FormDialog title={asking.title} submit={asking.action} danger disabled={!!asking.type && typed !== asking.type}
          onClose={() => setAsking(null)}
          onSubmit={async () => { await asking.run(); if (asking.done) toast(asking.done); }}>
          <div>{asking.body}</div>
          {asking.type && <TextField label={<>Type <code>{asking.type}</code> to confirm</>} value={typed} onChange={setTyped} autoComplete="off" />}
        </FormDialog>
      )}
      <div className="toasts" aria-live="polite">
        {toasts.map((t) => <div key={t.id} className={`toast ${t.tone}`}>{t.text}</div>)}
      </div>
    </Feedback.Provider>
  );
}

// --- table ------------------------------------------------------------------

export interface Column<T> {
  label: string;
  cell: (row: T) => ReactNode;
  /** Makes the column sortable and searchable. */
  text?: (row: T) => string | number;
  right?: boolean;
}

export function Table<T>({ rows, columns, rowKey, search, empty, pageSize = 50, tools }: {
  rows: T[]; columns: Column<T>[]; rowKey: (row: T, i: number) => string; search?: string; empty: ReactNode; pageSize?: number; tools?: ReactNode;
}) {
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<{ col: number; dir: 1 | -1 } | null>(null);
  const [page, setPage] = useState(0);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    let out = q ? rows.filter((r) => columns.some((c) => c.text && String(c.text(r)).toLowerCase().includes(q))) : rows;
    const get = sort && columns[sort.col]?.text;
    if (sort && get) {
      out = [...out].sort((a, b) => {
        const [x, y] = [get(a), get(b)];
        return sort.dir * (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true }));
      });
    }
    return out;
  }, [rows, columns, query, sort]);
  const pages = Math.max(1, Math.ceil(shown.length / pageSize));
  const at = Math.min(page, pages - 1);
  return (
    <div className="table-block">
      {(search || tools) && (
        <div className="table-tools">
          {search && <input type="search" aria-label={search} placeholder={search} value={query} onChange={(e) => { setQuery(e.target.value); setPage(0); }} />}
          {tools}
        </div>
      )}
      {shown.length === 0 ? <p className="empty">{rows.length ? `Nothing matches “${query}”.` : empty}</p> : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                {columns.map((c, i) => (
                  <th key={c.label || i} className={c.right ? 'right' : ''} aria-sort={sort?.col === i ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined}>
                    {c.text ? (
                      <button type="button" onClick={() => setSort((s) => (s?.col === i ? { col: i, dir: s.dir === 1 ? -1 : 1 } : { col: i, dir: 1 }))}>
                        {c.label}{sort?.col === i ? (sort.dir === 1 ? ' ↑' : ' ↓') : ''}
                      </button>
                    ) : c.label || <span className="sr">Actions</span>}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.slice(at * pageSize, (at + 1) * pageSize).map((r, i) => (
                <tr key={rowKey(r, i)}>{columns.map((c, j) => <td key={c.label || j} className={c.right ? 'right' : ''}>{c.cell(r)}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {pages > 1 && (
        <div className="pager">
          <Button disabled={at === 0} onClick={() => setPage(at - 1)}>Previous</Button>
          <span>{(at * pageSize + 1).toLocaleString()} to {Math.min(shown.length, (at + 1) * pageSize).toLocaleString()} of {shown.length.toLocaleString()}</span>
          <Button disabled={at === pages - 1} onClick={() => setPage(at + 1)}>Next</Button>
        </div>
      )}
    </div>
  );
}
