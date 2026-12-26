import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useCan, useCommand, useRun } from '../api.ts';
import { HostPicker, useHost } from '../hosts.tsx';
import { Button, ErrorNotice, FormDialog, Needs, Page, Section, Table, TextField, useFeedback } from '../ui.tsx';
import { JidLink } from './Users.tsx';

export function GroupsPage() {
  const picker = useHost();
  const { host } = picker;
  const can = useCan();
  const groups = useCommand<string[]>('srg_list', { host }, { enabled: !!host });
  const exec = useRun();
  const [form, setForm] = useState<{ group: string; label: string; description: string } | null>(null);
  const path = (g: string) => `/groups/${encodeURIComponent(host)}/${encodeURIComponent(g)}`;
  const navigate = useNavigate();
  return (
    <Page title="Shared groups" intro="Members of a shared group see each other in their contact lists without adding anyone."
      actions={can('srg_create') && <Button kind="primary" onClick={() => setForm({ group: '', label: '', description: '' })}>Create group</Button>}>
      <Needs command="srg_list">
        <ErrorNotice error={groups.error} />
        <Table rows={groups.data ?? []} rowKey={(g) => g} tools={<HostPicker {...picker} />} empty={groups.isLoading ? 'Loading…' : 'No shared groups on this host yet.'} columns={[
          { label: 'Group', text: (g) => g, cell: (g) => <Link to={path(g)}>{g}</Link> },
        ]} />
      </Needs>
      {form && (
        <FormDialog title="Create shared group" submit="Create group" onClose={() => setForm(null)} onSubmit={async () => {
          const group = form.group.trim();
          await exec.mutateAsync({ name: 'srg_create', args: { ...form, group, host, label: form.label || group, display: [group] } });
          await navigate(path(group));
        }}>
          <TextField label="Identifier" hint="Cannot be changed later." value={form.group} onChange={(group) => setForm({ ...form, group })} required autoFocus />
          <TextField label="Name in contact lists" value={form.label} onChange={(label) => setForm({ ...form, label })} />
          <TextField label="Description" value={form.description} onChange={(description) => setForm({ ...form, description })} />
        </FormDialog>
      )}
    </Page>
  );
}

export function GroupPage() {
  const { host = '', group = '' } = useParams();
  const id = { group, host };
  const can = useCan();
  const exec = useRun();
  const navigate = useNavigate();
  const { ask, toast } = useFeedback();
  const info = useCommand<{ key: string; value: string }[]>('srg_get_info', id);
  const members = useCommand<string[]>('srg_get_members', id);
  const displayed = useCommand<string[]>('srg_get_displayed', id);
  const [adding, setAdding] = useState<{ kind: 'member' | 'group'; value: string } | null>(null);
  const [editing, setEditing] = useState<{ key: string; value: string } | null>(null);
  const value = (key: string) => info.data?.find((i) => i.key === key)?.value ?? '';
  const failed = (e: Error) => toast(e.message, 'error');
  const back = { to: `/groups?host=${encodeURIComponent(host)}`, label: 'Shared groups' };
  return (
    <Page title={group} back={back} intro={`Shared group on ${host}.`} actions={can('srg_delete') && (
      <Button kind="danger" onClick={() => ask({
        title: `Delete ${group}?`, body: <p>Its members disappear from each other's contact lists.</p>, action: 'Delete group', type: group,
        run: () => exec.mutateAsync({ name: 'srg_delete', args: id }).then(() => navigate(back.to)), done: 'The group was deleted.',
      })}>Delete</Button>
    )}>
      <ErrorNotice error={info.error} />
      <Table rows={['label', 'description']} rowKey={(k) => k} empty="" columns={[
        { label: 'Setting', cell: (k) => (k === 'label' ? 'Name in contact lists' : 'Description') },
        { label: 'Value', cell: (k) => value(k) },
        { label: '', right: true, cell: (k) => can('srg_set_info') && <Button kind="quiet" onClick={() => setEditing({ key: k, value: value(k) })}>Change</Button> },
      ]} />
      <Section title="Members" actions={can('srg_user_add') && <Button onClick={() => setAdding({ kind: 'member', value: '' })}>Add member</Button>}>
        <ErrorNotice error={members.error} />
        <Table rows={members.data ?? []} rowKey={(m) => m} empty={members.isLoading ? 'Loading…' : 'No members yet.'} columns={[
          { label: 'Account', text: (m) => m, cell: (m) => <JidLink jid={m} /> },
          { label: '', right: true, cell: (m) => can('srg_user_del') && <Button kind="quiet" onClick={() => {
            const at = m.lastIndexOf('@');
            exec.mutate({ name: 'srg_user_del', args: { user: m.slice(0, at), host: m.slice(at + 1), group, grouphost: host } }, { onError: failed });
          }}>Remove</Button> },
        ]} />
      </Section>
      <Section title="Groups its members see" actions={can('srg_add_displayed') && <Button onClick={() => setAdding({ kind: 'group', value: '' })}>Add group</Button>}>
        <Table rows={displayed.data ?? []} rowKey={(g) => g} empty={displayed.isLoading ? 'Loading…' : 'Members see no groups.'} columns={[
          { label: 'Group', text: (g) => g, cell: (g) => g },
          { label: '', right: true, cell: (g) => can('srg_del_displayed') && <Button kind="quiet" onClick={() => exec.mutate({ name: 'srg_del_displayed', args: { ...id, del: g } }, { onError: failed })}>Remove</Button> },
        ]} />
      </Section>
      {adding && (
        <FormDialog title={adding.kind === 'member' ? 'Add member' : 'Add group'} submit="Add" onClose={() => setAdding(null)} onSubmit={() => {
          const v = adding.value.trim();
          if (adding.kind === 'group') return exec.mutateAsync({ name: 'srg_add_displayed', args: { ...id, add: v } });
          const at = v.lastIndexOf('@');
          return exec.mutateAsync({ name: 'srg_user_add', args: { user: at < 0 ? v : v.slice(0, at), host: at < 0 ? host : v.slice(at + 1), group, grouphost: host } });
        }}>
          <TextField label={adding.kind === 'member' ? 'Account' : 'Group identifier'} hint={adding.kind === 'member' ? <>Use <code>@all@</code> for everyone on the host.</> : undefined} value={adding.value} onChange={(value) => setAdding({ ...adding, value })} required autoFocus />
        </FormDialog>
      )}
      {editing && (
        <FormDialog title={editing.key === 'label' ? 'Change name' : 'Change description'} submit="Save" onClose={() => setEditing(null)} onSubmit={() => exec.mutateAsync({ name: 'srg_set_info', args: { ...id, ...editing } })}>
          <TextField label="Value" value={editing.value} onChange={(value) => setEditing({ ...editing, value })} autoFocus />
        </FormDialog>
      )}
    </Page>
  );
}
