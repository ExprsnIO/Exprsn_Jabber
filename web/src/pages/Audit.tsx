import { useQuery } from '@tanstack/react-query';
import { api } from '../api.ts';
import { Badge, ErrorNotice, Page, Table, when } from '../ui.tsx';

interface Entry { time: string; jid: string; ip: string; action: string; details?: unknown; ok: boolean; error?: string }

export function AuditPage() {
  const audit = useQuery({ queryKey: ['audit'], queryFn: () => api<{ entries: Entry[] }>('GET', '/audit') , staleTime: 0 });
  return (
    <Page title="Change history" intro="Sign-ins and every change made through this tool. Passwords and tokens are never written down.">
      <ErrorNotice error={audit.error} />
      <Table rows={audit.data?.entries ?? []} rowKey={(e, i) => `${e.time}${i}`} search="Search the history" empty={audit.isLoading ? 'Loading…' : 'Nothing has been recorded yet.'} columns={[
        { label: 'When', text: (e) => e.time, cell: (e) => when(e.time) },
        { label: 'Who', text: (e) => e.jid, cell: (e) => <>{e.jid}<br /><span className="dim">{e.ip}</span></> },
        { label: 'What', text: (e) => `${e.action} ${JSON.stringify(e.details ?? '')}`, cell: (e) => <><strong>{e.action}</strong>{e.details !== undefined && Object.keys(e.details as object).length > 0 && <code className="details">{JSON.stringify(e.details)}</code>}{e.error && <p className="hint">{e.error}</p>}</> },
        { label: 'Result', text: (e) => (e.ok ? 'Done' : 'Failed'), cell: (e) => (e.ok ? <Badge tone="ok">Done</Badge> : <Badge tone="bad">Failed</Badge>) },
      ]} />
    </Page>
  );
}
