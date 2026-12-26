import { useCommand, useRun } from '../api.ts';
import { Badge, Button, ErrorNotice, Needs, Notice, Page, Table, useFeedback } from '../ui.tsx';

interface Spec { name: string; summary: string }

export function CommunityPage() {
  const available = useCommand<Spec[] | Record<string, string>>('modules_available');
  const installed = useCommand<Spec[] | Record<string, string>>('modules_installed');
  const exec = useRun();
  const { ask, toast } = useFeedback();
  // ejabberd sends lists of name and text pairs as an object.
  const list = (d?: Spec[] | Record<string, string>): Spec[] => (Array.isArray(d) ? d : Object.entries(d ?? {}).map(([name, summary]) => ({ name, summary })));
  const have = new Set(list(installed.data).map((m) => m.name));
  const rows = [...new Map([...list(available.data), ...list(installed.data)].map((m) => [m.name, m])).values()];
  return (
    <Page title="Community modules" intro={<>Extra modules from the <a href="https://github.com/processone/ejabberd-contrib" target="_blank" rel="noreferrer">ejabberd-contrib</a> collection.</>}
      actions={<Button busy={exec.isPending && exec.variables?.name === 'modules_update_specs'} onClick={() => exec.mutate({ name: 'modules_update_specs' }, { onSuccess: () => toast('The list is up to date.'), onError: (e) => toast(e.message, 'error') })}>Update list</Button>}>
      <Needs command="modules_available">
        <Notice>These run inside ejabberd with full access. Install only the ones you trust, then turn them on in the configuration file.</Notice>
        <ErrorNotice error={available.error ?? installed.error} />
        <Table rows={rows} rowKey={(m) => m.name} search="Search community modules" empty={available.isLoading ? 'Loading…' : 'The list is empty. Update it to download the current one.'} columns={[
          { label: 'Module', text: (m) => m.name, cell: (m) => <>{m.name} {have.has(m.name) && <Badge tone="ok">Installed</Badge>}</> },
          { label: 'About', text: (m) => m.summary, cell: (m) => m.summary },
          { label: '', right: true, cell: (m) => {
            const verb = have.has(m.name) ? 'uninstall' : 'install';
            return <Button kind="quiet" onClick={() => ask({
              title: `${verb === 'install' ? 'Install' : 'Uninstall'} ${m.name}?`, body: <p>{verb === 'install' ? 'ejabberd downloads and compiles the module on the server.' : 'The module stops and its files are removed.'}</p>,
              action: verb === 'install' ? 'Install' : 'Uninstall', run: () => exec.mutateAsync({ name: `module_${verb}`, args: { module: m.name } }), done: `${m.name} was ${verb}ed.`,
            })}>{verb === 'install' ? 'Install' : 'Uninstall'}</Button>;
          } },
        ]} />
      </Needs>
    </Page>
  );
}
