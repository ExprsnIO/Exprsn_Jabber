import { useId, useState, type FormEvent } from 'react';
import { ApiError, useCommand, useRun, type Args } from './api.ts';
import { Badge, Button, ErrorNotice, Markup, Notice, Table, useFeedback, type Column } from './ui.tsx';
import type { Arg, Command } from './types.ts';

const isList = (a: Arg) => a.type === 'list' || a.type === 'binary_or_list';
const simpleList = (a: Arg) => a.type === 'binary_or_list' || (a.type === 'list' && a.element?.type !== 'tuple' && a.element?.type !== 'list');

const blank = (a: Arg): unknown => {
  if (simpleList(a)) return '';
  if (a.type === 'list') return [];
  if (a.type === 'tuple') return Object.fromEntries((a.fields ?? []).map((f) => [f.name, blank(f)]));
  return '';
};

/** Turns what was typed into what ejabberd expects. */
export function encode(a: Arg, v: unknown): unknown {
  if (simpleList(a)) {
    const items = String(v).split('\n').map((s) => s.trim()).filter(Boolean);
    return a.element ? items.map((i) => encode(a.element!, i)) : items;
  }
  if (a.type === 'list') return (v as unknown[]).map((i) => encode(a.element!, i));
  if (a.type === 'tuple') return Object.fromEntries((a.fields ?? []).map((f) => [f.name, encode(f, (v as Args)[f.name])]));
  if (a.type === 'integer') {
    if (!/^-?\d+$/.test(String(v).trim())) throw new Error(`${a.name} must be a whole number.`);
    return Number(v);
  }
  return v;
}

const label = (name: string) => name.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
const example = (e: unknown): string => (Array.isArray(e) ? e.map((x) => (Array.isArray(x) ? x.join(' = ') : String(x))).join(', ') : String(e ?? ''));

function ArgInput({ arg, value, onChange, hosts }: { arg: Arg; value: unknown; onChange: (v: unknown) => void; hosts: string[] }) {
  const id = useId();
  if (arg.type === 'list' && !simpleList(arg)) {
    const items = value as unknown[];
    return (
      <fieldset>
        <legend>{label(arg.name)}</legend>
        {arg.desc && <p className="hint"><Markup text={arg.desc} /></p>}
        {items.map((item, i) => (
          <div className="repeat" key={i}>
            <ArgInput arg={arg.element!} value={item} hosts={hosts} onChange={(v) => onChange(items.map((x, j) => (j === i ? v : x)))} />
            <Button kind="quiet" onClick={() => onChange(items.filter((_, j) => j !== i))}>Remove</Button>
          </div>
        ))}
        <Button onClick={() => onChange([...items, blank(arg.element!)])}>Add {label(arg.element!.name).toLowerCase()}</Button>
      </fieldset>
    );
  }
  if (arg.type === 'tuple') {
    const v = value as Args;
    return <div className="inline-fields">{arg.fields!.map((f) => <ArgInput key={f.name} arg={f} value={v[f.name]} hosts={hosts} onChange={(x) => onChange({ ...v, [f.name]: x })} />)}</div>;
  }
  const suggestions = /^(host|grouphost|server|vhost|localhost)$/.test(arg.name) ? hosts : arg.name === 'service' ? hosts.map((h) => `conference.${h}`) : [];
  const hint = [arg.desc, isList(arg) ? 'One per line.' : '', arg.example !== undefined && example(arg.example) !== '' ? `Example: ${example(arg.example)}` : ''].filter(Boolean).join(' ');
  const long = /^(body|text|message|stanza|xml|content|reason)$/.test(arg.name) || isList(arg);
  const secret = /pass|secret/.test(arg.name) && arg.name !== 'passwordhash';
  return (
    <div className="field">
      <label htmlFor={id}>{label(arg.name)}</label>
      {long
        ? <textarea id={id} rows={3} value={String(value)} onChange={(e) => onChange(e.target.value)} />
        : <input id={id} type={secret ? 'password' : 'text'} autoComplete={secret ? 'new-password' : 'off'} inputMode={arg.type === 'integer' ? 'numeric' : undefined} list={suggestions.length ? `${id}-s` : undefined} value={String(value)} onChange={(e) => onChange(e.target.value)} />}
      {suggestions.length > 0 && <datalist id={`${id}-s`}>{suggestions.map((s) => <option key={s} value={s} />)}</datalist>}
      {hint && <p className="hint"><Markup text={hint} /></p>}
    </div>
  );
}

/** A form for any ejabberd command, made from its own description. */
export function CommandForm({ command, preset = {} }: { command: Command; preset?: Record<string, string> }) {
  const hosts = useCommand<string[]>('registered_vhosts').data ?? [];
  const [values, setValues] = useState<Args>(() => Object.fromEntries(command.args.map((a) => [a.name, preset[a.name] ?? blank(a)])));
  const [formError, setFormError] = useState<unknown>();
  const { ask } = useFeedback();
  const exec = useRun();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setFormError(undefined);
    let args: Args;
    try {
      args = Object.fromEntries(command.args.map((a) => [a.name, encode(a, values[a.name])]));
    } catch (err) {
      setFormError(err);
      return;
    }
    if (command.risk !== 'danger') return exec.mutate({ name: command.name, args });
    ask({
      title: `Run ${command.name}?`,
      body: <p><Markup text={command.desc.replace(/\.$/, '')} />. This can remove data, interrupt people who are connected, or be hard to undo.</p>,
      action: 'Run command',
      type: command.name,
      run: () => exec.mutateAsync({ name: command.name, args }),
    });
  };
  return (
    <form className="command-form" onSubmit={submit}>
      {command.args.map((a) => <ArgInput key={a.name} arg={a} value={values[a.name]} hosts={hosts} onChange={(v) => setValues((s) => ({ ...s, [a.name]: v }))} />)}
      <Button type="submit" kind={command.risk === 'danger' ? 'danger' : 'primary'} busy={exec.isPending}>Run {command.name}</Button>
      <ErrorNotice error={formError ?? exec.error} />
      {exec.isSuccess && <div className="result" aria-live="polite"><h3>Result</h3><Result value={exec.data} type={command.result} /></div>}
    </form>
  );
}

const plain = (v: unknown): string => (v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v));

export function Result({ value, type }: { value: unknown; type?: Arg }) {
  if (type?.type === 'rescode') return value === 0 ? <Notice tone="ok">Done.</Notice> : <Notice tone="warn">ejabberd answered “no” ({plain(value)}).</Notice>;
  if (Array.isArray(value)) {
    if (value.length === 0) return <p className="empty">The answer is an empty list.</p>;
    if (typeof value[0] === 'object' && value[0] !== null) {
      const rows = value as Record<string, unknown>[];
      const columns: Column<Record<string, unknown>>[] = Object.keys(rows[0]!).map((k) => ({ label: k, text: (r) => (typeof r[k] === 'number' ? r[k] : plain(r[k])), cell: (r) => plain(r[k]) }));
      return <Table rows={rows} columns={columns} rowKey={(_, i) => String(i)} search="Search the result" empty="" />;
    }
    return <Table rows={value.map(plain)} columns={[{ label: type?.element?.name ?? 'value', text: (r) => r, cell: (r) => r }]} rowKey={(r, i) => `${i}${r}`} search="Search the result" empty="" />;
  }
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value);
    if (entries.length === 0) return <p className="empty">The answer is empty.</p>;
    return <dl className="facts">{entries.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{plain(v)}</dd></div>)}</dl>;
  }
  return <pre className="output">{plain(value) || 'Done.'}</pre>;
}

export const RiskBadge = ({ risk }: { risk: Command['risk'] }) =>
  risk === 'danger' ? <Badge tone="bad">Take care</Badge> : risk === 'write' ? <Badge tone="warn">Changes data</Badge> : <Badge tone="dim">Reads only</Badge>;

/** Treats "there is no such thing" answers as empty instead of as an error. */
export const isMissing = (err: unknown) => err instanceof ApiError && (err.status === 404 || err.status === 422);
