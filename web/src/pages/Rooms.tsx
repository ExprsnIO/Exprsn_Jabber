import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useCan, useCommand, useRun } from '../api.ts';
import { Badge, Button, ErrorNotice, FormDialog, Needs, Page, plural, Section, SelectField, Table, TextField, useFeedback, when } from '../ui.tsx';
import { JidLink } from './Users.tsx';

interface Room { jid: string; public: string; participants: number }

export function RoomsPage() {
  const can = useCan();
  const hosts = useCommand<string[]>('registered_vhosts').data ?? [];
  const list = useCommand<Room[]>('muc_online_rooms_by_regex', { service: 'global', regex: '.*' });
  const exec = useRun();
  const navigate = useNavigate();
  const [form, setForm] = useState<{ room: string; service: string; title: string; persistent: string } | null>(null);
  return (
    <Page title="Rooms" intro={list.data && `${plural(list.data.length, 'active room')}.`}
      actions={can('create_room_with_opts') && <Button kind="primary" onClick={() => setForm({ room: '', service: `conference.${hosts[0] ?? ''}`, title: '', persistent: 'true' })}>Create room</Button>}>
      <Needs command="muc_online_rooms_by_regex">
        <ErrorNotice error={list.error} />
        <Table rows={list.data ?? []} rowKey={(r) => r.jid} search="Search rooms" empty={list.isLoading ? 'Loading…' : 'No rooms yet.'} columns={[
          { label: 'Room', text: (r) => r.jid, cell: (r) => <Link to={`/rooms/${encodeURIComponent(r.jid)}`}>{r.jid}</Link> },
          { label: 'Listed', text: (r) => r.public, cell: (r) => (r.public === 'true' ? <Badge tone="ok">Public</Badge> : <Badge tone="dim">Hidden</Badge>) },
          { label: 'People', right: true, text: (r) => r.participants, cell: (r) => r.participants.toLocaleString() },
        ]} />
      </Needs>
      {form && (
        <FormDialog title="Create room" submit="Create room" onClose={() => setForm(null)} onSubmit={async () => {
          await exec.mutateAsync({ name: 'create_room_with_opts', args: { room: form.room.trim(), service: form.service.trim(), options: [{ name: 'persistent', value: form.persistent }, ...(form.title ? [{ name: 'title', value: form.title }] : [])] } });
          await navigate(`/rooms/${encodeURIComponent(`${form.room.trim()}@${form.service.trim()}`)}`);
        }}>
          <TextField label="Room name" value={form.room} onChange={(room) => setForm({ ...form, room })} required autoFocus />
          <TextField label="Service" hint="The address of the group chat service, usually conference. and the host." value={form.service} onChange={(service) => setForm({ ...form, service })} required />
          <TextField label="Title" value={form.title} onChange={(title) => setForm({ ...form, title })} />
          <SelectField label="When everyone leaves" value={form.persistent} onChange={(persistent) => setForm({ ...form, persistent })} options={[{ value: 'true', label: 'Keep the room' }, { value: 'false', label: 'Remove the room' }]} />
        </FormDialog>
      )}
    </Page>
  );
}

export function RoomPage() {
  const { jid = '' } = useParams();
  const at = jid.lastIndexOf('@');
  const id = { room: jid.slice(0, at), service: jid.slice(at + 1) };
  const can = useCan();
  const exec = useRun();
  const navigate = useNavigate();
  const { ask, toast } = useFeedback();
  const options = useCommand<Record<string, string>>('get_room_options', id);
  const people = useCommand<{ jid: string; nick: string; role: string }[]>('get_room_occupants', id, { poll: 10_000 });
  const members = useCommand<{ jid: string; affiliation: string; reason: string }[]>('get_room_affiliations', id);
  const history = useCommand<{ timestamp: string; message: string }[]>('get_room_history', id);
  const [editing, setEditing] = useState<{ name: string; value: string } | null>(null);
  const [member, setMember] = useState<{ jid: string; affiliation: string } | null>(null);
  const back = { to: '/rooms', label: 'Rooms' };

  if (options.error) return <Page title={jid} back={back}><ErrorNotice error={options.error} /></Page>;
  const setAffiliation = (who: string, affiliation: string) => {
    const i = who.lastIndexOf('@');
    if (i < 1) throw new Error('Enter an address such as anna@example.org.');
    return exec.mutateAsync({ name: 'set_room_affiliation', args: { ...id, user: who.slice(0, i), host: who.slice(i + 1), affiliation } });
  };
  return (
    <Page title={jid} back={back} intro={options.data?.title || undefined} actions={can('destroy_room') && (
      <Button kind="danger" onClick={() => ask({
        title: `Delete ${jid}?`, body: <p>Everyone in the room is removed and its settings are lost.</p>, action: 'Delete room', type: jid,
        run: () => exec.mutateAsync({ name: 'destroy_room', args: id }).then(() => navigate('/rooms')), done: `${jid} was deleted.`,
      })}>Delete</Button>
    )}>
      <Section title="People here now">
        <ErrorNotice error={people.error} />
        <Table rows={people.data ?? []} rowKey={(p) => p.jid} empty={people.isLoading ? 'Loading…' : 'Nobody is in the room.'} columns={[
          { label: 'Nickname', text: (p) => p.nick, cell: (p) => p.nick },
          { label: 'Account', text: (p) => p.jid, cell: (p) => <JidLink jid={p.jid} /> },
          { label: 'Role', text: (p) => p.role, cell: (p) => p.role },
        ]} />
      </Section>
      <Section title="Members and bans" actions={can('set_room_affiliation') && <Button onClick={() => setMember({ jid: '', affiliation: 'member' })}>Add</Button>}>
        <ErrorNotice error={members.error} />
        <Table rows={members.data ?? []} rowKey={(m) => m.jid} empty={members.isLoading ? 'Loading…' : 'No owners, members or bans are set.'} columns={[
          { label: 'Account', text: (m) => m.jid, cell: (m) => <JidLink jid={m.jid} /> },
          { label: 'Affiliation', text: (m) => m.affiliation, cell: (m) => m.affiliation },
          { label: 'Reason', text: (m) => m.reason, cell: (m) => m.reason },
          { label: '', right: true, cell: (m) => can('set_room_affiliation') && (
            <>
              <Button kind="quiet" onClick={() => setMember({ jid: m.jid, affiliation: m.affiliation })}>Change</Button>
              <Button kind="quiet" onClick={() => void setAffiliation(m.jid, 'none').catch((e: Error) => toast(e.message, 'error'))}>Remove</Button>
            </>
          ) },
        ]} />
      </Section>
      <Section title="Settings">
        <Table rows={Object.entries(options.data ?? {})} rowKey={([k]) => k} pageSize={100} search="Search settings" empty={options.isLoading ? 'Loading…' : 'No settings to show.'} columns={[
          { label: 'Setting', text: ([k]) => k, cell: ([k]) => <code>{k}</code> },
          { label: 'Value', text: ([, v]) => v, cell: ([k, v]) => (k === 'password' && v ? 'Set' : v) },
          { label: '', right: true, cell: ([name, value]) => can('change_room_option') && <Button kind="quiet" onClick={() => setEditing({ name, value })}>Change</Button> },
        ]} />
      </Section>
      {!!history.data?.length && (
        <Section title="Recent messages">
          <Table rows={history.data} rowKey={(_, i) => String(i)} empty="" columns={[
            { label: 'Time', text: (h) => h.timestamp, cell: (h) => when(h.timestamp) },
            { label: 'Message', text: (h) => h.message, cell: (h) => {
              const x = new DOMParser().parseFromString(h.message, 'text/xml');
              const from = x.documentElement.getAttribute('from')?.split('/').slice(1).join('/');
              const body = x.querySelector('body')?.textContent;
              return body ? <>{from && <strong>{from}: </strong>}{body}</> : <code>{h.message}</code>;
            } },
          ]} />
        </Section>
      )}
      {editing && (
        <FormDialog title={`Change ${editing.name}`} submit="Save" onClose={() => setEditing(null)} onSubmit={() => exec.mutateAsync({ name: 'change_room_option', args: { ...id, option: editing.name, value: editing.value } })}>
          {editing.value === 'true' || editing.value === 'false'
            ? <SelectField label={editing.name} value={editing.value} onChange={(value) => setEditing({ ...editing, value })} options={['true', 'false']} />
            : <TextField label={editing.name} value={editing.value} onChange={(value) => setEditing({ ...editing, value })} autoFocus />}
        </FormDialog>
      )}
      {member && (
        <FormDialog title="Set affiliation" submit="Save" onClose={() => setMember(null)} onSubmit={() => setAffiliation(member.jid.trim(), member.affiliation)}>
          <TextField label="Account" placeholder="anna@example.org" value={member.jid} onChange={(v) => setMember({ ...member, jid: v })} required autoFocus />
          <SelectField label="Affiliation" value={member.affiliation} onChange={(affiliation) => setMember({ ...member, affiliation })} options={['owner', 'admin', 'member', { value: 'outcast', label: 'outcast (banned)' }, 'none']} />
        </FormDialog>
      )}
    </Page>
  );
}
