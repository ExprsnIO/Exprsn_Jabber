import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { useCan, useCatalog, useConfig, useSaveConfig, useSession } from '../api.ts';
import { CommandForm, RiskBadge } from '../command.tsx';
import { OptionsForm } from '../options.tsx';
import type { ConfigFile, Module } from '../types.ts';
import { Badge, Button, ErrorNotice, Loading, Markup, Notice, Page, plural, Section, useFeedback } from '../ui.tsx';

type Modules = Record<string, Record<string, unknown> | null>;
const modulesOf = (config?: ConfigFile) => (config?.values.modules ?? {}) as Modules;

/** Hosts that give a module its own settings through host_config or append_host_config. */
function hostOverrides(config: ConfigFile | undefined, name: string): string[] {
  const found = new Set<string>();
  for (const key of ['host_config', 'append_host_config']) {
    const hosts = (config?.values[key] ?? {}) as Record<string, { modules?: Modules } | null>;
    for (const [host, c] of Object.entries(hosts)) if (c?.modules && name in c.modules) found.add(host);
  }
  return [...found];
}

export function ConfigHint() {
  const { configMissing } = useSession();
  return (
    <Notice>
      {configMissing
        ? <>To change this from here, point <code>EJABBERD_CONFIG_PATH</code> at your <code>ejabberd.yml</code> and restart the admin tool. Until then this page shows the reference only.</>
        : <>This account may not change the configuration. It needs the <code>reload_config</code> and <code>dump_config</code> commands in <code>api_permissions</code>.</>}
    </Notice>
  );
}

export function ModulesPage() {
  const { modules } = useCatalog();
  const { configEnabled } = useSession();
  const config = useConfig();
  const [query, setQuery] = useState('');
  const [show, setShow] = useState('all');
  const on = modulesOf(config.data);
  const known = new Set(modules.map((m) => m.name));
  const extra: Module[] = Object.keys(on).filter((n) => !known.has(n)).map((name) => ({ name, category: 'Other modules in your configuration', desc: 'Not part of ejabberd itself.', options: [] }));
  const q = query.trim().toLowerCase();
  const list = [...modules, ...extra].filter((m) => (!q || m.name.includes(q) || m.desc.toLowerCase().includes(q)) && (show === 'all' || (show === 'on') === m.name in on));
  const categories = [...new Set(list.map((m) => m.category))].sort();
  return (
    <Page title="Modules" intro={config.data ? `${Object.keys(on).length} of ${modules.length + extra.length} modules are on.` : `ejabberd comes with ${modules.length} modules.`}>
      {!configEnabled && <ConfigHint />}
      <ErrorNotice error={config.error} />
      <div className="table-tools">
        <input type="search" aria-label="Search modules" placeholder="Search modules" value={query} onChange={(e) => setQuery(e.target.value)} />
        {config.data && (
          <select aria-label="Which modules to show" value={show} onChange={(e) => setShow(e.target.value)}>
            <option value="all">All modules</option><option value="on">Turned on</option><option value="off">Turned off</option>
          </select>
        )}
      </div>
      {list.length === 0 && <p className="empty">No modules match.</p>}
      {categories.map((c) => (
        <Section key={c} title={c}>
          <ul className="cards">
            {list.filter((m) => m.category === c).map((m) => (
              <li key={m.name}>
                <Link to={`/modules/${m.name}`}>{m.name}</Link>
                {config.data && (m.name in on ? <Badge tone="ok">On</Badge> : <Badge tone="dim">Off</Badge>)}
                <p><Markup text={summary(m.desc)} /></p>
              </li>
            ))}
          </ul>
        </Section>
      ))}
    </Page>
  );
}

/** The first sentence, without links, since the whole card is one. */
function summary(desc: string): string {
  const first = desc.split('\n')[0]!.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');
  const end = first.search(/\.(\s|$)/);
  return (end > 20 ? first.slice(0, end + 1) : first).replace(/:$/, '…');
}

export function ModulePage() {
  const { name = '' } = useParams();
  const catalog = useCatalog();
  const { configEnabled } = useSession();
  const config = useConfig();
  const save = useSaveConfig();
  const can = useCan();
  const { ask, toast } = useFeedback();
  const [openCommand, setOpenCommand] = useState<string | null>(null);
  const mod = catalog.modules.find((m) => m.name === name);
  const on = modulesOf(config.data);
  const isOn = name in on;
  const values = on[name] ?? {};
  // mod_muc_admin and the like hold the commands for the module they belong to.
  const commands = catalog.commands.filter((c) => c.module === name);
  const overrides = hostOverrides(config.data, name);
  const back = { to: '/modules', label: 'Modules' };
  if (!mod && config.isLoading) return <Loading />;
  if (!mod && !isOn) return <Page title={name} back={back}><p className="empty">There is no module with this name.</p></Page>;

  const change = (value: unknown) => save.mutateAsync({ etag: config.data!.etag, changes: [{ path: ['modules', name], value }] });
  const neededBy = catalog.modules.filter((m) => m.name in on && m.depends?.some((d) => d.module === name && d.type === 'hard')).map((m) => m.name);
  const missing = (mod?.depends ?? []).filter((d) => d.type === 'hard' && !(d.module in on));
  return (
    <Page title={name} back={back} actions={config.data && (isOn
      ? <Button onClick={() => ask({
        title: `Turn off ${name}?`, action: 'Turn off',
        body: <><p>The module and its settings are removed from the configuration file. A backup is kept.</p>{neededBy.length > 0 && <Notice tone="warn">Needed by {neededBy.join(', ')}.</Notice>}</>,
        run: () => change(undefined), done: `${name} is off.`,
      })}>Turn off</Button>
      : <Button kind="primary" busy={save.isPending} onClick={() => change({}).then(() => toast(`${name} is on.`), (e: Error) => toast(e.message, 'error'))}>Turn on</Button>)}>
      <div className="lede">
        {config.data && (isOn ? <Badge tone="ok">On</Badge> : <Badge tone="dim">Off</Badge>)}
        {mod && mod.desc.split('\n').filter(Boolean).map((p, i) => <p key={i}><Markup text={p} /></p>)}
        {mod?.note && <p className="dim">{mod.note}</p>}
        {mod?.depends && <p className="dim">Works with {mod.depends.map((d, i) => <span key={d.module}>{i > 0 && ', '}<Link to={`/modules/${d.module}`}>{d.module}</Link>{d.type === 'hard' && ' (required)'}</span>)}.</p>}
      </div>
      {!configEnabled && <ConfigHint />}
      <ErrorNotice error={config.error} />
      {config.data && missing.length > 0 && <Notice tone="warn">Needs {missing.map((m) => m.module).join(', ')}, which {missing.length === 1 ? 'is' : 'are'} off.</Notice>}
      {overrides.length > 0 && <Notice>{overrides.join(', ')} {overrides.length === 1 ? 'has its' : 'have their'} own settings for this module. Change those in the <Link to="/config">configuration file</Link>.</Notice>}

      <Section title="Options">
        {config.data && !isOn && <p className="dim">Turn the module on to change its options.</p>}
        <OptionsForm key={name} options={mod?.options ?? []} values={values} readOnly={!config.data || !isOn}
          onSave={async (changes) => {
            // Merged with the current options, so it stays one change to one module.
            const next = Object.fromEntries(Object.entries({ ...values, ...changes }).filter(([, v]) => v !== undefined));
            await change(next);
            toast(`${name} was updated.`);
          }} />
      </Section>

      {commands.length > 0 && (
        <Section title="Commands">
          {commands.every((c) => !can(c.name)) && <p className="dim">These become available when the module is on and <code>api_permissions</code> allows them.</p>}
          <ul className="accordion">
            {commands.map((c) => (
              <li key={c.name}>
                <button type="button" aria-expanded={openCommand === c.name} disabled={!can(c.name)} onClick={() => setOpenCommand(openCommand === c.name ? null : c.name)}>
                  <code>{c.name}</code><span>{c.desc}</span><RiskBadge risk={c.risk} />
                </button>
                {openCommand === c.name && <div className="panel">{c.longdesc && <p><Markup text={c.longdesc} /></p>}<CommandForm command={c} /></div>}
              </li>
            ))}
          </ul>
        </Section>
      )}
      {mod?.example && <Section title="Example"><pre>{mod.example}</pre></Section>}
      {mod && <p className="dim foot">{plural(mod.options.length, 'option')}, as documented by ejabberd {catalog.ejabberd}.</p>}
    </Page>
  );
}
