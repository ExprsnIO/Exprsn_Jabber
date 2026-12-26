import { useCan, useCommand, useRun } from '../api.ts';
import { Button, duration, ErrorNotice, Needs, Page, plural, Table, useFeedback } from '../ui.tsx';
import { JidLink } from './Users.tsx';

interface Info { jid: string; connection: string; ip: string; port: number; priority: number; node: string; uptime: number; status: string; resource: string; statustext: string; software: string; device: string }

export function SessionsPage() {
  const list = useCommand<Info[]>('connected_users_info', {}, { poll: 10_000 });
  const exec = useRun();
  const can = useCan();
  const { toast } = useFeedback();
  const kick = (s: Info) => {
    const [bare = '', ...rest] = s.jid.split('/');
    const at = bare.lastIndexOf('@');
    exec.mutate({ name: 'kick_session', args: { user: bare.slice(0, at), host: bare.slice(at + 1), resource: rest.join('/') || s.resource, reason: 'Disconnected by an administrator' } }, {
      onSuccess: () => toast(`${s.jid} was disconnected.`), onError: (e) => toast(e.message, 'error'),
    });
  };
  return (
    <Page title="Connections" intro={list.data && `${plural(list.data.length, 'open connection')}. The list refreshes every 10 seconds.`}>
      <Needs command="connected_users_info">
        <ErrorNotice error={list.error} />
        <Table rows={list.data ?? []} rowKey={(s) => s.jid} search="Search connections" empty={list.isLoading ? 'Loading…' : 'Nobody is connected right now.'} columns={[
          { label: 'Account', text: (s) => s.jid, cell: (s) => <JidLink jid={s.jid} /> },
          { label: 'App', text: (s) => `${s.software} ${s.device}`.trim(), cell: (s) => [s.software, s.device].filter(Boolean).join(' on ') || 'Unknown' },
          { label: 'State', text: (s) => s.status, cell: (s) => [s.status, s.statustext].filter(Boolean).join(': ') },
          { label: 'From', text: (s) => s.ip, cell: (s) => s.ip },
          { label: 'Connection', text: (s) => s.connection, cell: (s) => s.connection },
          { label: 'Node', text: (s) => s.node, cell: (s) => s.node },
          { label: 'For', right: true, text: (s) => s.uptime, cell: (s) => duration(s.uptime) },
          { label: '', right: true, cell: (s) => can('kick_session') && <Button kind="quiet" onClick={() => kick(s)}>Disconnect</Button> },
        ]} />
      </Needs>
    </Page>
  );
}
