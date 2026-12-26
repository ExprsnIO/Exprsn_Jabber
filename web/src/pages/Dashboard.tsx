import { Link } from 'react-router';
import { useQueries } from '@tanstack/react-query';
import { run, useCan, useCommand } from '../api.ts';
import { duration, ErrorNotice, Loading, Page, Section, Table } from '../ui.tsx';
import { NodesTable } from './Cluster.tsx';

const POLL = 10_000;

export function Dashboard() {
  const can = useCan();
  const status = useCommand<string>('status', {}, { poll: POLL });
  const uptime = useCommand<number>('stats', { name: 'uptimeseconds' }, { poll: POLL });
  const online = useCommand<number>('connected_users_number', {}, { poll: POLL });
  const registered = useCommand<number>('stats', { name: 'registeredusers' }, { poll: POLL });
  const rooms = useCommand<number>('muc_online_rooms_count', { service: 'global' }, { poll: POLL });
  const s2sIn = useCommand<number>('incoming_s2s_number', {}, { poll: POLL });
  const s2sOut = useCommand<number>('outgoing_s2s_number', {}, { poll: POLL });
  const processes = useCommand<number>('stats', { name: 'processes' }, { poll: POLL });
  const hosts = useCommand<string[]>('registered_vhosts');
  const perHost = useQueries({
    queries: (can('stats_host') ? hosts.data ?? [] : []).flatMap((host) => (['registeredusers', 'onlineusers'] as const).map((name) => ({
      queryKey: ['cmd', 'stats_host', { name, host }],
      queryFn: () => run<number>('stats_host', { name, host }, true),
      refetchInterval: POLL,
    }))),
  });
  const rows = (hosts.data ?? []).map((host, i) => ({ host, registered: perHost[i * 2]?.data, online: perHost[i * 2 + 1]?.data }));
  const version = /ejabberd ([\d.]+)/.exec(status.data ?? '')?.[1];
  const tiles: [string, string | undefined, string?][] = [
    ['Online now', online.data?.toLocaleString(), '/sessions'],
    ['Accounts', registered.data?.toLocaleString(), '/users'],
    ['Active rooms', rooms.data?.toLocaleString(), '/rooms'],
    ['Server links in', s2sIn.data?.toLocaleString()],
    ['Server links out', s2sOut.data?.toLocaleString()],
    ['Processes', processes.data?.toLocaleString()],
  ];
  return (
    <Page title="Overview" intro={status.data ? `ejabberd ${version ?? ''} is running${uptime.data !== undefined ? ` and has been up for ${duration(uptime.data)}` : ''}.` : undefined}>
      <ErrorNotice error={status.error ?? online.error} />
      {status.isLoading && <Loading />}
      <div className="tiles">
        {tiles.filter(([, v]) => v !== undefined).map(([label, value, to]) => {
          const body = <><span>{label}</span><strong>{value}</strong></>;
          return to ? <Link className="tile" key={label} to={to}>{body}</Link> : <div className="tile" key={label}>{body}</div>;
        })}
      </div>
      <Section title="Hosts">
        <Table rows={rows} rowKey={(r) => r.host} empty="No hosts to show." columns={[
          { label: 'Host', text: (r) => r.host, cell: (r) => <Link to={`/users?host=${encodeURIComponent(r.host)}`}>{r.host}</Link> },
          { label: 'Accounts', right: true, text: (r) => r.registered ?? 0, cell: (r) => r.registered?.toLocaleString() ?? '–' },
          { label: 'Online', right: true, text: (r) => r.online ?? 0, cell: (r) => r.online?.toLocaleString() ?? '–' },
        ]} />
      </Section>
      {can('list_cluster_detailed') && <Section title="Nodes"><NodesTable /></Section>}
    </Page>
  );
}
