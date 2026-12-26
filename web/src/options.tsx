import { useState } from 'react';
import { parseDocument, stringify } from 'yaml';
import { Badge, Button, ErrorNotice, Field, Markup } from './ui.tsx';
import type { Option } from './types.ts';

export const toYaml = (v: unknown) => (v === undefined ? '' : stringify(v, { version: '1.1', lineWidth: 0 }).trimEnd());

/** Parses one YAML value the way ejabberd will read it. */
export function fromYaml(text: string): unknown {
  const doc = parseDocument(text, { version: '1.1' });
  if (doc.errors.length) throw new Error(doc.errors[0]!.message.split('\n')[0]);
  return doc.toJS();
}

const show = (o: Option, v: unknown) => (o.secret && typeof v === 'string' ? v : toYaml(v));

function parse(o: Option, text: string): unknown {
  if (text.trim() === '') return undefined;
  if (o.secret && o.kind !== 'yaml') return text;
  if (o.kind !== 'text') return fromYaml(text);
  // Plain text such as "@HOST@ chat" is not valid YAML but is a fine value.
  try {
    const v = fromYaml(text);
    return v !== null && typeof v === 'object' ? text.trim() : v;
  } catch {
    return text.trim();
  }
}

/** Edits the options that catalog entries describe, plus any others already in the file. */
export function OptionsForm({ options, values, onSave, saveLabel = 'Save and reload', readOnly }: {
  options: Option[];
  values: Record<string, unknown>;
  /** Receives only what changed; `undefined` means "back to the default". */
  onSave: (changes: Record<string, unknown>) => Promise<unknown>;
  saveLabel?: string;
  readOnly?: boolean;
}) {
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [filter, setFilter] = useState('');
  const [onlySet, setOnlySet] = useState(false);
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);

  const known = new Set(options.map((o) => o.name));
  const extra: Option[] = Object.keys(values).filter((k) => !known.has(k)).map((name) => ({ name, value: '', kind: 'yaml', desc: 'This option is not in the reference for this ejabberd version.' }));
  const all = [...options, ...extra];
  const q = filter.trim().toLowerCase();
  const visible = all.filter((o) => (!onlySet || o.name in values || o.name in drafts) && (!q || o.name.includes(q) || o.desc.toLowerCase().includes(q)));
  const changed = all.filter((o) => o.name in drafts && drafts[o.name] !== show(o, values[o.name]));

  const save = async () => {
    setError(undefined);
    const changes: Record<string, unknown> = {};
    for (const o of changed) {
      try {
        changes[o.name] = parse(o, drafts[o.name]!);
      } catch (err) {
        setError(new Error(`${o.name}: ${(err as Error).message}`));
        return;
      }
    }
    setBusy(true);
    try {
      await onSave(changes);
      setDrafts({});
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  if (all.length === 0) return <p className="empty">This has no options to set.</p>;
  return (
    <div className="options">
      {all.length > 6 && (
        <div className="table-tools">
          <input type="search" aria-label="Find an option" placeholder="Find an option" value={filter} onChange={(e) => setFilter(e.target.value)} />
          <label className="check"><input type="checkbox" checked={onlySet} onChange={(e) => setOnlySet(e.target.checked)} /> Only options that are set</label>
        </div>
      )}
      {visible.length === 0 && <p className="empty">No options match.</p>}
      {visible.map((o) => (
        <OptionRow key={o.name} option={o} isSet={o.name in values} readOnly={readOnly}
          text={drafts[o.name] ?? show(o, values[o.name])}
          onChange={(t) => setDrafts((d) => ({ ...d, [o.name]: t }))} />
      ))}
      {(changed.length > 0 || !!error) && (
        <div className="save-bar">
          <ErrorNotice error={error} />
          <div className="actions">
            <span>{changed.length === 1 ? '1 option changed' : `${changed.length} options changed`}</span>
            <Button onClick={() => { setDrafts({}); setError(undefined); }}>Discard</Button>
            <Button kind="primary" busy={busy} disabled={changed.length === 0} onClick={save}>{saveLabel}</Button>
          </div>
        </div>
      )}
    </div>
  );
}

function OptionRow({ option: o, text, isSet, readOnly, onChange }: { option: Option; text: string; isSet: boolean; readOnly?: boolean; onChange: (t: string) => void }) {
  const placeholder = o.default ? `Default: ${o.default}` : 'Default';
  return (
    <div className="option">
      <Field label={<><code>{o.name}</code>{isSet && <Badge tone="ok">Set</Badge>}{o.backend && <Badge tone="dim">{o.backend} only</Badge>}</>}>
        {(id) => {
          if (o.kind === 'boolean' || o.kind === 'enum') {
            const choices = o.kind === 'boolean' ? ['true', 'false'] : o.choices!;
            return (
              <select id={id} value={text} disabled={readOnly} onChange={(e) => onChange(e.target.value)}>
                <option value="">{placeholder}</option>
                {text && !choices.includes(text) && <option>{text}</option>}
                {choices.map((c) => <option key={c}>{c}</option>)}
              </select>
            );
          }
          if (o.kind === 'yaml') {
            return <textarea id={id} className="mono" spellCheck={false} disabled={readOnly} rows={Math.min(16, Math.max(1, text.split('\n').length))} placeholder={placeholder} value={text} onChange={(e) => onChange(e.target.value)} />;
          }
          return (
            <>
              <input id={id} type={o.secret ? 'password' : 'text'} autoComplete={o.secret ? 'new-password' : 'off'} inputMode={o.kind === 'integer' ? 'numeric' : undefined}
                list={o.choices ? `${id}-c` : undefined} disabled={readOnly} placeholder={placeholder} value={text} onChange={(e) => onChange(e.target.value)} />
              {o.choices && <datalist id={`${id}-c`}>{o.choices.map((c) => <option key={c} value={c} />)}</datalist>}
            </>
          );
        }}
      </Field>
      <div className="option-doc">
        <p><Markup text={o.desc} /></p>
        <p className="dim">{o.value && <>Takes <code>{o.value}</code></>}{o.value && o.note ? ' · ' : ''}{o.note}</p>
        {o.options && (
          <details>
            <summary>{o.options.length} settings inside</summary>
            <dl>{o.options.map((s) => <div key={s.name}><dt><code>{s.name}</code></dt><dd><Markup text={s.desc} /></dd></div>)}</dl>
          </details>
        )}
        {o.example && <details><summary>Example</summary><pre>{o.example}</pre></details>}
      </div>
    </div>
  );
}
