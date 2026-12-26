import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { api, useCan, useCommand, useRun, useSession } from '../api.ts';
import { Button, ErrorNotice, Notice, Page, SelectField, useFeedback } from '../ui.tsx';

const LEVELS = ['none', 'emergency', 'alert', 'critical', 'error', 'warning', 'notice', 'info', 'debug'];

export function LogsPage() {
  const { logsEnabled } = useSession();
  const can = useCan();
  const { toast } = useFeedback();
  const level = useCommand<string>('get_loglevel');
  const exec = useRun();
  const [query, setQuery] = useState('');
  const [min, setMin] = useState('info');
  const log = useQuery({ queryKey: ['logs'], queryFn: () => api<{ lines: string[]; size: number }>('GET', '/logs', undefined, true), enabled: logsEnabled, refetchInterval: 5_000 });
  const box = useRef<HTMLPreElement>(null);
  const stick = useRef(true);
  const allowed = new Set(LEVELS.slice(1, LEVELS.indexOf(min) + 1));
  const q = query.toLowerCase();
  let keep = true;
  const lines = (log.data?.lines ?? []).map((text) => {
    const m = /^\d{4}-\d\d-\d\d \S+ \[(\w+)\]/.exec(text)?.[1];
    if (m) keep = allowed.has(m); // Lines without a level belong to the entry above.
    return { text, level: m, keep };
  }).filter((l) => l.keep && (!q || l.text.toLowerCase().includes(q))).slice(-2000);
  useEffect(() => {
    if (stick.current && box.current) box.current.scrollTop = box.current.scrollHeight;
  });
  return (
    <Page title="Server log" actions={can('rotate_log') && <Button onClick={() => exec.mutate({ name: 'rotate_log' }, { onSuccess: () => toast('A new log file was started.'), onError: (e) => toast(e.message, 'error') })}>Start a new file</Button>}>
      {level.data && can('set_loglevel') && (
        <div className="narrow">
          <SelectField label="How much ejabberd writes" value={level.data} options={LEVELS} hint="Lasts until ejabberd restarts. Set loglevel in Settings to keep it."
            onChange={(loglevel) => exec.mutate({ name: 'set_loglevel', args: { loglevel } }, { onSuccess: () => toast(`The log level is now ${loglevel}.`), onError: (e) => toast(e.message, 'error') })} />
        </div>
      )}
      {!logsEnabled ? <Notice>To read the log here, point <code>EJABBERD_LOG_PATH</code> at <code>ejabberd.log</code> and restart the admin tool. The account also needs the <code>reload_config</code> and <code>dump_config</code> commands.</Notice> : (
        <>
          <ErrorNotice error={log.error} />
          <div className="table-tools">
            <input type="search" aria-label="Search the log" placeholder="Search the log" value={query} onChange={(e) => setQuery(e.target.value)} />
            <select aria-label="Show entries from" value={min} onChange={(e) => setMin(e.target.value)}>
              <option value="debug">Everything</option><option value="info">Info and worse</option><option value="warning">Warnings and worse</option><option value="error">Errors only</option>
            </select>
          </div>
          <pre ref={box} className="log" tabIndex={0} aria-label="Log entries" onScroll={(e) => { const t = e.currentTarget; stick.current = t.scrollHeight - t.scrollTop - t.clientHeight < 40; }}>
            {lines.length === 0 ? 'No entries match.' : lines.map((l, i) => <span key={i} className={l.level && ['error', 'critical', 'alert', 'emergency'].includes(l.level) ? 'bad' : l.level === 'warning' ? 'warn' : ''}>{l.text}{'\n'}</span>)}
          </pre>
        </>
      )}
    </Page>
  );
}
