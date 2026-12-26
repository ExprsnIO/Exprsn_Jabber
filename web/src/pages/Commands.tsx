import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { useCan, useCatalog, useRun, useSession, type Args } from '../api.ts';
import { CommandForm, Result, RiskBadge } from '../command.tsx';
import { Button, ErrorNotice, Field, Markup, Needs, Page, Table } from '../ui.tsx';

export function CommandsPage() {
  const { commands, shellOnly } = useCatalog();
  const { allowed } = useSession();
  const can = useCan();
  const [params, setParams] = useSearchParams();
  const tag = params.get('tag') ?? '';
  const [all, setAll] = useState(false);
  const known = new Set([...commands.map((c) => c.name), ...shellOnly]);
  const others = (allowed ?? []).filter((n) => !known.has(n)).map((name) => ({ name, desc: 'Added by a community module.', tags: ['other'], risk: 'write' as const }));
  const every = [...commands, ...others];
  const tags = [...new Set(every.flatMap((c) => c.tags))].sort();
  const rows = every.filter((c) => (!tag || c.tags.includes(tag)) && (all || can(c.name)));
  return (
    <Page title="Commands" intro="Everything the ejabberd API can do, each with its own form.">
      <Table rows={rows} rowKey={(c) => c.name} search="Search commands" pageSize={100} empty="No commands here. This account may not be allowed to run them, or their module is off." tools={
        <>
          <select aria-label="Topic" value={tag} onChange={(e) => setParams(e.target.value ? { tag: e.target.value } : {})}>
            <option value="">All topics</option>
            {tags.map((t) => <option key={t} value={t}>{t.replace(/_/g, ' ')}</option>)}
          </select>
          <label className="check"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> Also show ones I cannot run now</label>
        </>
      } columns={[
        { label: 'Command', text: (c) => c.name, cell: (c) => <Link to={`/commands/${c.name}`}>{c.name}</Link> },
        { label: 'What it does', text: (c) => c.desc, cell: (c) => <Markup text={c.desc} /> },
        { label: 'Effect', text: (c) => c.risk, cell: (c) => <RiskBadge risk={c.risk} /> },
      ]} />
    </Page>
  );
}

export function CommandPage() {
  const { name = '' } = useParams();
  const command = useCatalog().commands.find((c) => c.name === name);
  const back = { to: '/commands', label: 'Commands' };
  if (!command) return <Page title={name} back={back} intro="This command is not in the reference, so write its arguments as JSON."><RawCommand key={name} name={name} /></Page>;
  return (
    <Page title={name} back={back} intro={<Markup text={command.desc} />}>
      <div className="lede">
        <RiskBadge risk={command.risk} />
        {command.longdesc?.split('\n').filter(Boolean).map((p, i) => <p key={i}><Markup text={p} /></p>)}
        {command.resultDesc && <p className="dim">Returns: <Markup text={command.resultDesc} /></p>}
        {command.module.startsWith('mod_') && <p className="dim">From <Link to={`/modules/${command.module}`}>{command.module}</Link>.</p>}
      </div>
      <Needs command={name}><CommandForm key={name} command={command} /></Needs>
    </Page>
  );
}

function RawCommand({ name }: { name: string }) {
  const [text, setText] = useState('{}');
  const [bad, setBad] = useState<Error>();
  const exec = useRun();
  return (
    <form className="command-form" onSubmit={(e) => {
      e.preventDefault();
      setBad(undefined);
      let args: Args;
      try { args = JSON.parse(text) as Args; } catch (err) { setBad(err as Error); return; }
      exec.mutate({ name, args });
    }}>
      <Field label="Arguments">{(id) => <textarea id={id} className="mono" rows={6} spellCheck={false} value={text} onChange={(e) => setText(e.target.value)} />}</Field>
      <Button type="submit" kind="primary" busy={exec.isPending}>Run {name}</Button>
      <ErrorNotice error={bad ?? exec.error} />
      {exec.isSuccess && <div className="result"><h3>Result</h3><Result value={exec.data} /></div>}
    </form>
  );
}
