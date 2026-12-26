import { useState } from 'react';
import { useCan, useCommand, useRun } from '../api.ts';
import { Badge, Button, duration, ErrorNotice, FormDialog, Needs, Notice, Page, Table, TextField, useFeedback } from '../ui.tsx';

interface Node { name: string; running: string; status: string; online_users: number; processes: number; uptime_seconds: number; master_node: string }

export function NodesTable({ manage }: { manage?: boolean }) {
  const nodes = useCommand<Node[]>('list_cluster_detailed', {}, { poll: 10_000 });
  const exec = useRun();
  const { ask } = useFeedback();
  const list = nodes.data ?? [];
  return (
    <>
      <ErrorNotice error={nodes.error} />
      <Table rows={list} rowKey={(n) => n.name} empty={nodes.isLoading ? 'Loading…' : 'No nodes to show.'} columns={[
        { label: 'Node', text: (n) => n.name, cell: (n) => n.name },
        { label: 'State', cell: (n) => (n.running === 'true' ? <Badge tone="ok">Running</Badge> : <Badge tone="bad">Stopped</Badge>) },
        { label: 'Online', right: true, text: (n) => n.online_users, cell: (n) => n.online_users.toLocaleString() },
        { label: 'Processes', right: true, text: (n) => n.processes, cell: (n) => n.processes.toLocaleString() },
        { label: 'Uptime', right: true, text: (n) => n.uptime_seconds, cell: (n) => duration(n.uptime_seconds) },
        ...(manage && list.length > 1 ? [{
          label: '', right: true, cell: (n: Node) => (
            <Button kind="quiet" onClick={() => ask({
              title: `Remove ${n.name} from the cluster?`, body: <p>The node stops sharing data with the others.</p>, action: 'Remove node', type: n.name,
              run: () => exec.mutateAsync({ name: 'leave_cluster', args: { node: n.name } }), done: 'The node left the cluster.',
            })}>Remove</Button>
          ),
        }] : []),
      ]} />
    </>
  );
}

export function ClusterPage() {
  const [joining, setJoining] = useState(false);
  const [node, setNode] = useState('');
  const exec = useRun();
  const can = useCan();
  return (
    <Page title="Cluster" intro="The ejabberd nodes that work together as one server."
      actions={can('join_cluster') && <Button kind="primary" onClick={() => setJoining(true)}>Join a cluster</Button>}>
      <Needs command="list_cluster_detailed"><NodesTable manage /></Needs>
      {joining && (
        <FormDialog title="Join a cluster" submit="Join" danger onClose={() => setJoining(false)} onSubmit={() => exec.mutateAsync({ name: 'join_cluster', args: { node } })}>
          <Notice tone="warn">This node drops its own database and takes over the one from the cluster. Back it up first if you need it.</Notice>
          <TextField label="Node to join" placeholder="ejabberd@main" value={node} onChange={setNode} required />
        </FormDialog>
      )}
    </Page>
  );
}
