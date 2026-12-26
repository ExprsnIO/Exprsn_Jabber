import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useCan, useCommand, useRun } from '../api.ts';
import { isMissing, Result } from '../command.tsx';
import { HostPicker, useHost } from '../hosts.tsx';
import { Badge, Button, duration, ErrorNotice, FormDialog, Loading, Needs, Page, plural, Section, SelectField, Table, TextField, useFeedback, when } from '../ui.tsx';

const userPath = (host: string, user: string) => `/users/${encodeURIComponent(host)}/${encodeURIComponent(user)}`;
export function JidLink({ jid }: { jid: string }) {
  const bare = jid.split('/')[0]!;
  const at = bare.lastIndexOf('@');
  return at > 0 ? <Link to={userPath(bare.slice(at + 1), bare.slice(0, at))}>{jid}</Link> : <>{jid}</>;
}

export function UsersPage() {
  const picker = useHost();
  const { host } = picker;
  const can = useCan();
  const users = useCommand<string[]>('registered_users', { host }, { enabled: !!host });
  const online = useCommand<string[]>('connected_users_vhost', { host }, { enabled: !!host });
  const banned = useCommand<string[]>('list_banned', { host }, { enabled: !!host });
  const [adding, setAdding] = useState(false);
  const isOnline = new Set((online.data ?? []).map((j) => j.split('/')[0]!.split('@')[0]!));
  const isBanned = new Set((banned.data ?? []).map((j) => j.split('@')[0]!));
  const rows = (users.data ?? []).map((user) => ({ user, state: isBanned.has(user) ? 'Banned' : isOnline.has(user) ? 'Online' : 'Offline' }));
  return (
    <Page title="Accounts" intro={users.data && `${plural(rows.length, 'account')} on ${host}.`}
      actions={can('register') && <Button kind="primary" onClick={() => setAdding(true)}>Add account</Button>}>
      <Needs command="registered_users">
        <ErrorNotice error={users.error} />
        <Table rows={rows} rowKey={(r) => r.user} search="Search accounts" tools={<HostPicker {...picker} />} empty={users.isLoading ? 'Loading…' : 'No accounts on this host yet.'} columns={[
          { label: 'Account', text: (r) => r.user, cell: (r) => <Link to={userPath(host, r.user)}>{r.user}@{host}</Link> },
          { label: 'State', text: (r) => r.state, cell: (r) => <Badge tone={r.state === 'Online' ? 'ok' : r.state === 'Banned' ? 'bad' : 'dim'}>{r.state}</Badge> },
        ]} />
      </Needs>
      {adding && <AddUser host={host} hosts={picker.hosts} onClose={() => setAdding(false)} />}
    </Page>
  );
}

function AddUser({ host: initial, hosts, onClose }: { host: string; hosts: string[]; onClose: () => void }) {
  const [user, setUser] = useState('');
  const [host, setHost] = useState(initial);
  const [password, setPassword] = useState('');
  const exec = useRun();
  const { toast } = useFeedback();
  return (
    <FormDialog title="Add account" submit="Add account" onClose={onClose} onSubmit={async () => {
      await exec.mutateAsync({ name: 'register', args: { user: user.trim(), host, password } });
      toast(`${user.trim()}@${host} was added.`);
    }}>
      <TextField label="Username" value={user} onChange={setUser} autoComplete="off" autoCapitalize="none" required autoFocus />
      <SelectField label="Host" value={host} onChange={setHost} options={hosts} />
      <TextField label="Password" type="password" value={password} onChange={setPassword} autoComplete="new-password" required />
    </FormDialog>
  );
}

interface SessionInfo { connection: string; ip: string; port: number; priority: number; node: string; uptime: number; status: string; resource: string; statustext: string; software: string; device: string }
interface Contact { jid: string; nick: string; subscription: string; pending: string; groups: string[] | string }

export function UserPage() {
  const { host = '', user = '' } = useParams();
  const jid = `${user}@${host}`;
  const who = { user, host };
  const can = useCan();
  const exec = useRun();
  const navigate = useNavigate();
  const { ask, toast } = useFeedback();
  const [dialog, setDialog] = useState<'password' | 'ban' | 'contact' | 'message' | null>(null);
  const [form, setForm] = useState<Record<string, string>>({});
  const set = (k: string) => (v: string) => setForm((f) => ({ ...f, [k]: v }));
  const open = (d: typeof dialog, initial: Record<string, string> = {}) => { setForm(initial); setDialog(d); };

  const exists = useCommand<number>('check_account', who);
  const last = useCommand<{ timestamp: string; status: string }>('get_last', who);
  const sessions = useCommand<SessionInfo[]>('user_sessions_info', who);
  const roster = useCommand<Contact[]>('get_roster', who);
  const ban = useCommand<Record<string, string>>('get_ban_details', who);
  const offline = useCommand<number>('get_offline_count', who);
  const mam = useCommand<number>('get_mam_count', who);
  const rooms = useCommand<string[]>('get_user_rooms', who);
  const isBanned = !!ban.data && Object.keys(ban.data).length > 0;

  if (exists.data === 1) return <Page title={jid} back={{ to: `/users?host=${encodeURIComponent(host)}`, label: 'Accounts' }}><p className="empty">There is no account with this address.</p></Page>;

  const facts: [string, React.ReactNode][] = [
    ['Last activity', sessions.data?.length ? 'Online now' : last.data && (last.data.timestamp ? `${when(last.data.timestamp)}${last.data.status ? ` (${last.data.status})` : ''}` : last.data.status)],
    ['Messages waiting', offline.data?.toLocaleString()],
    ['Archived messages', mam.data?.toLocaleString()],
  ];
  return (
    <Page title={jid} back={{ to: `/users?host=${encodeURIComponent(host)}`, label: 'Accounts' }} actions={
      <>
        {can('change_password') && <Button onClick={() => open('password')}>Change password</Button>}
        {can('send_message') && <Button onClick={() => open('message')}>Send message</Button>}
        {can('ban_account') && (isBanned
          ? <Button onClick={() => exec.mutate({ name: 'unban_account', args: who }, { onSuccess: () => toast('The account can sign in again.'), onError: (e) => toast(e.message, 'error') })}>Lift ban</Button>
          : <Button onClick={() => open('ban')}>Ban</Button>)}
        {can('unregister') && (
          <Button kind="danger" onClick={() => ask({
            title: `Delete ${jid}?`, body: <p>The account, its contacts and its stored messages are removed. This cannot be undone.</p>, action: 'Delete account', type: jid,
            run: () => exec.mutateAsync({ name: 'unregister', args: who }).then(() => navigate(`/users?host=${encodeURIComponent(host)}`)), done: `${jid} was deleted.`,
          })}>Delete</Button>
        )}
      </>
    }>
      <ErrorNotice error={exists.error} />
      {isBanned && <Section title="Banned"><Result value={ban.data} /></Section>}
      <dl className="facts">{facts.filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>

      <Section title="Connections" actions={!!sessions.data?.length && can('kick_user') && (
        <Button onClick={() => exec.mutate({ name: 'kick_user', args: who }, { onSuccess: () => toast('All connections were closed.'), onError: (e) => toast(e.message, 'error') })}>Disconnect all</Button>
      )}>
        <ErrorNotice error={sessions.error} />
        <Table rows={sessions.data ?? []} rowKey={(s) => s.resource} empty={sessions.isLoading ? 'Loading…' : 'Not connected.'} columns={[
          { label: 'Device', text: (s) => s.resource, cell: (s) => [s.software, s.device].filter(Boolean).join(' on ') || s.resource },
          { label: 'Resource', text: (s) => s.resource, cell: (s) => s.resource },
          { label: 'State', cell: (s) => [s.status, s.statustext].filter(Boolean).join(': ') },
          { label: 'From', text: (s) => s.ip, cell: (s) => `${s.ip} (${s.connection})` },
          { label: 'For', right: true, text: (s) => s.uptime, cell: (s) => duration(s.uptime) },
          { label: '', right: true, cell: (s) => can('kick_session') && <Button kind="quiet" onClick={() => exec.mutate({ name: 'kick_session', args: { ...who, resource: s.resource, reason: 'Disconnected by an administrator' } }, { onError: (e) => toast(e.message, 'error') })}>Disconnect</Button> },
        ]} />
      </Section>

      {can('get_roster') && (
        <Section title="Contacts" actions={can('add_rosteritem') && <Button onClick={() => open('contact', { subs: 'both' })}>Add contact</Button>}>
          {roster.error && !isMissing(roster.error) ? <ErrorNotice error={roster.error} /> : null}
          <Table rows={roster.data ?? []} rowKey={(c) => c.jid} search={(roster.data?.length ?? 0) > 10 ? 'Search contacts' : undefined} empty={roster.isLoading ? 'Loading…' : 'No contacts.'} columns={[
            { label: 'Address', text: (c) => c.jid, cell: (c) => <JidLink jid={c.jid} /> },
            { label: 'Name', text: (c) => c.nick, cell: (c) => c.nick },
            { label: 'Groups', text: (c) => String(c.groups), cell: (c) => (Array.isArray(c.groups) ? c.groups.join(', ') : c.groups) },
            { label: 'Subscription', text: (c) => c.subscription, cell: (c) => c.subscription },
            { label: '', right: true, cell: (c) => can('delete_rosteritem') && (
              <Button kind="quiet" onClick={() => {
                const at = c.jid.lastIndexOf('@');
                ask({ title: `Remove ${c.jid}?`, body: <p>{jid} no longer has this contact.</p>, action: 'Remove contact', run: () => exec.mutateAsync({ name: 'delete_rosteritem', args: { ...who, contactuser: c.jid.slice(0, Math.max(0, at)), contacthost: c.jid.slice(at + 1) } }) });
              }}>Remove</Button>
            ) },
          ]} />
        </Section>
      )}

      {can('get_user_rooms') && (
        <Section title="Rooms">
          {rooms.isLoading ? <Loading /> : rooms.data?.length ? <ul className="bare">{rooms.data.map((r) => <li key={r}><Link to={`/rooms/${encodeURIComponent(r)}`}>{r}</Link></li>)}</ul> : <p className="empty">Not in any room now.</p>}
        </Section>
      )}

      {dialog === 'password' && (
        <FormDialog title={`New password for ${jid}`} submit="Change password" onClose={() => setDialog(null)} onSubmit={() => exec.mutateAsync({ name: 'change_password', args: { ...who, newpass: form.password } }).then(() => toast('The password was changed.'))}>
          <TextField label="New password" type="password" autoComplete="new-password" value={form.password ?? ''} onChange={set('password')} required autoFocus />
        </FormDialog>
      )}
      {dialog === 'ban' && (
        <FormDialog title={`Ban ${jid}?`} submit="Ban account" danger onClose={() => setDialog(null)} onSubmit={() => exec.mutateAsync({ name: 'ban_account', args: { ...who, reason: form.reason ?? '' } }).then(() => toast(`${jid} is banned.`))}>
          <p>The account is disconnected and cannot sign in until the ban is lifted.</p>
          <TextField label="Reason" value={form.reason ?? ''} onChange={set('reason')} autoFocus />
        </FormDialog>
      )}
      {dialog === 'message' && (
        <FormDialog title={`Message to ${jid}`} submit="Send" onClose={() => setDialog(null)} onSubmit={() => exec.mutateAsync({ name: 'send_message', args: { type: 'normal', from: host, to: jid, subject: form.subject ?? '', body: form.body ?? '' } }).then(() => toast('The message was sent.'))}>
          <TextField label="Subject" value={form.subject ?? ''} onChange={set('subject')} />
          <TextField label="Message" value={form.body ?? ''} onChange={set('body')} required />
        </FormDialog>
      )}
      {dialog === 'contact' && (
        <FormDialog title="Add contact" submit="Add contact" onClose={() => setDialog(null)} onSubmit={() => {
          const at = (form.jid ?? '').lastIndexOf('@');
          if (at < 1) throw new Error('Enter an address such as anna@example.org.');
          return exec.mutateAsync({ name: 'add_rosteritem', args: { ...who, contactuser: form.jid!.slice(0, at), contacthost: form.jid!.slice(at + 1).trim(), nick: form.nick ?? '', groups: (form.groups ?? '').split(',').map((g) => g.trim()).filter(Boolean), subs: form.subs } });
        }}>
          <TextField label="Address" value={form.jid ?? ''} onChange={set('jid')} required autoFocus />
          <TextField label="Name" value={form.nick ?? ''} onChange={set('nick')} />
          <TextField label="Groups" hint="Separate several with commas." value={form.groups ?? ''} onChange={set('groups')} />
          <SelectField label="Subscription" value={form.subs ?? 'both'} onChange={set('subs')} options={['both', 'from', 'to', 'none']} hint="Only this account's list changes. Add the contact on the other side too if both should see each other." />
        </FormDialog>
      )}
    </Page>
  );
}
