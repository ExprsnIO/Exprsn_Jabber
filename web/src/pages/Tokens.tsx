import { useState } from 'react';
import { useCan, useCommand, useRun } from '../api.ts';
import { Button, Dialog, duration, ErrorNotice, Field, FormDialog, Needs, Page, Table, TextField, useFeedback } from '../ui.tsx';

interface Token { token: string; user: string; scope: string; expires_in: string }

export function TokensPage() {
  const list = useCommand<Token[]>('oauth_list_tokens');
  const exec = useRun();
  const can = useCan();
  const { ask } = useFeedback();
  const [form, setForm] = useState<{ jid: string; days: string; scopes: string } | null>(null);
  const [created, setCreated] = useState<string | null>(null);
  return (
    <Page title="Access tokens" intro="OAuth tokens let scripts and other tools use the ejabberd API without a password."
      actions={can('oauth_issue_token') && <Button kind="primary" onClick={() => setForm({ jid: '', days: '30', scopes: 'ejabberd:admin' })}>Create token</Button>}>
      <Needs command="oauth_list_tokens">
        <ErrorNotice error={list.error} />
        <Table rows={list.data ?? []} rowKey={(t) => t.token} search="Search tokens" empty={list.isLoading ? 'Loading…' : 'No tokens yet.'} columns={[
          { label: 'Token', cell: (t) => <code>{t.token.slice(0, 6)}…</code> },
          { label: 'Account', text: (t) => t.user, cell: (t) => t.user },
          { label: 'Allows', text: (t) => t.scope, cell: (t) => t.scope },
          { label: 'Expires in', cell: (t) => (/^\d+/.test(t.expires_in) ? duration(parseInt(t.expires_in, 10)) : t.expires_in) },
          { label: '', right: true, cell: (t) => can('oauth_revoke_token') && <Button kind="quiet" onClick={() => ask({ title: 'Revoke this token?', body: <p>Anything that uses it stops working.</p>, action: 'Revoke token', run: () => exec.mutateAsync({ name: 'oauth_revoke_token', args: { token: t.token } }), done: 'The token was revoked.' })}>Revoke</Button> },
        ]} />
      </Needs>
      {form && (
        <FormDialog title="Create token" submit="Create token" onClose={() => setForm(null)} onSubmit={async () => {
          const at = form.jid.lastIndexOf('@');
          const days = Number(form.days);
          if (at < 1) throw new Error('Enter an address such as admin@example.org.');
          if (!(days > 0)) throw new Error('Enter how many days the token should last.');
          const t = await exec.mutateAsync({ name: 'oauth_issue_token', args: { user: form.jid.slice(0, at), host: form.jid.slice(at + 1).trim(), ttl: Math.round(days * 86400), scopes: form.scopes.split(/[\s,;]+/).filter(Boolean) } }).catch((err: Error) => {
            // ejabberd answers "badpass" when oauth_access leaves the account out, which is the default.
            throw /badpass/i.test(err.message) ? new Error('ejabberd does not let this account use tokens. Set oauth_access under Settings, Sign-in, to a rule that includes it, or to "all".') : err;
          }) as { token: string };
          setCreated(t.token);
        }}>
          <TextField label="Account" placeholder="admin@example.org" value={form.jid} onChange={(jid) => setForm({ ...form, jid })} required autoFocus />
          <TextField label="Days until it expires" inputMode="numeric" value={form.days} onChange={(days) => setForm({ ...form, days })} required />
          <TextField label="Scopes" hint={<><code>ejabberd:admin</code>, <code>sasl_auth</code>, or the names of single commands.</>} value={form.scopes} onChange={(scopes) => setForm({ ...form, scopes })} required />
        </FormDialog>
      )}
      {created && (
        <Dialog title="Copy your token" onClose={() => setCreated(null)}>
          <Field label="Token" hint="Anyone who has it can act as this account.">{(id) => <input id={id} readOnly className="mono" value={created} onFocus={(e) => e.target.select()} />}</Field>
          <div className="dialog-foot"><Button kind="primary" onClick={() => setCreated(null)}>Done</Button></div>
        </Dialog>
      )}
    </Page>
  );
}
