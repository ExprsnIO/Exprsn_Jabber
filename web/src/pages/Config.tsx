import { yaml } from '@codemirror/lang-yaml';
import { useQuery } from '@tanstack/react-query';
import CodeMirror, { EditorView } from '@uiw/react-codemirror';
import { useMemo, useState, useSyncExternalStore } from 'react';
import { api, useConfig, useSaveConfig, useSession } from '../api.ts';
import { Button, ErrorNotice, Loading, Page, Section, Table, useFeedback, when } from '../ui.tsx';
import { ConfigHint } from './Modules.tsx';

const dark = window.matchMedia('(prefers-color-scheme: dark)');
const useDark = () => useSyncExternalStore((cb) => { dark.addEventListener('change', cb); return () => dark.removeEventListener('change', cb); }, () => dark.matches);

export default function ConfigPage() {
  const { configEnabled } = useSession();
  const config = useConfig();
  const save = useSaveConfig();
  const { toast } = useFeedback();
  const [draft, setDraft] = useState<string | null>(null);
  /** The version the draft started from, so someone else's change is noticed. */
  const [base, setBase] = useState('');
  const isDark = useDark();
  const extensions = useMemo(() => [yaml(), EditorView.contentAttributes.of({ 'aria-label': 'Configuration file' })], []);
  const backups = useQuery({ queryKey: ['config-backups'], queryFn: () => api<{ backups: { id: string; size: number; time: string }[] }>('GET', '/config/backups'), enabled: configEnabled });
  if (!configEnabled) return <Page title="Configuration file"><ConfigHint /></Page>;
  if (!config.data) return <Page title="Configuration file">{config.error ? <ErrorNotice error={config.error} /> : <Loading />}</Page>;
  const { text, etag, path, parseError } = config.data;
  const edited = draft !== null && draft !== text;
  const edit = (t: string) => { if (draft === null) setBase(etag); setDraft(t); };
  return (
    <Page title="Configuration file" intro={<><code>{path}</code>. ejabberd checks the file when you save. If it finds a mistake, nothing changes.</>} actions={
      <>
        <Button disabled={!edited} onClick={() => { setDraft(null); save.reset(); }}>Discard changes</Button>
        <Button kind="primary" busy={save.isPending} disabled={!edited} onClick={() => save.mutate({ text: draft!, etag: base }, { onSuccess: () => { setDraft(null); toast('The configuration is saved and running.'); } })}>Save and reload</Button>
      </>
    }>
      <ErrorNotice error={save.error ?? (parseError ? new Error(parseError) : null)} />
      <CodeMirror className="editor" value={draft ?? text} onChange={edit} height="65vh" theme={isDark ? 'dark' : 'light'} extensions={extensions} />
      <Section title="Earlier versions">
        <Table rows={backups.data?.backups ?? []} rowKey={(b) => b.id} pageSize={10} empty="A copy is kept here each time you change something." columns={[
          { label: 'Replaced', text: (b) => b.time, cell: (b) => when(b.time) },
          { label: 'Size', right: true, text: (b) => b.size, cell: (b) => `${(b.size / 1024).toFixed(1)} KB` },
          { label: '', right: true, cell: (b) => <Button kind="quiet" onClick={() => api<{ text: string }>('GET', `/config/backups/${b.id}`).then((r) => { edit(r.text); window.scrollTo(0, 0); toast('Opened in the editor. Save to use this version.'); }, (e: Error) => toast(e.message, 'error'))}>Open in editor</Button> },
        ]} />
      </Section>
    </Page>
  );
}
