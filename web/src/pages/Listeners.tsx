import { useState } from 'react';
import { useCatalog, useConfig, useSaveConfig, useSession } from '../api.ts';
import { fromYaml, toYaml } from '../options.tsx';
import { Button, ErrorNotice, Field, FormDialog, Notice, Page, SelectField, Table, TextField, useFeedback } from '../ui.tsx';
import { ConfigHint } from './Modules.tsx';

type Listener = Record<string, unknown> & { port?: number | string; ip?: string; transport?: string; module?: string };

const PURPOSE: Record<string, string> = {
  ejabberd_c2s: 'Chat apps', ejabberd_s2s_in: 'Other servers', ejabberd_http: 'Web and API', ejabberd_service: 'External components',
  ejabberd_stun: 'Call setup (STUN/TURN)', ejabberd_sip: 'SIP phones', mod_mqtt: 'MQTT devices', ejabberd_xmlrpc: 'XML-RPC (old)',
};
const servesApi = (l: Listener) => JSON.stringify(l.request_handlers ?? {}).includes('mod_http_api');

export function ListenersPage() {
  const catalog = useCatalog();
  const { configEnabled } = useSession();
  const config = useConfig();
  const save = useSaveConfig();
  const { ask, toast } = useFeedback();
  const [edit, setEdit] = useState<{ index: number; port: string; ip: string; transport: string; module: string; rest: string } | null>(null);
  const listen = (config.data?.values.listen ?? []) as Listener[];
  const put = (next: Listener[]) => save.mutateAsync({ etag: config.data!.etag, changes: [{ path: ['listen'], value: next }] });
  const open = (index: number) => {
    const { port = '', ip = '', transport = 'tcp', module = 'ejabberd_c2s', ...rest } = listen[index] ?? {};
    setEdit({ index, port: String(port), ip, transport, module, rest: Object.keys(rest).length ? toYaml(rest) : '' });
  };
  const info = catalog.listeners.find((l) => l.name === edit?.module);
  return (
    <Page title="Listeners" intro="The ports ejabberd answers on, and what it does there." actions={config.data && <Button kind="primary" onClick={() => open(-1)}>Add listener</Button>}>
      {!configEnabled && <ConfigHint />}
      <ErrorNotice error={config.error} />
      {config.data && (
        <Table rows={listen.map((l, index) => ({ l, index }))} rowKey={(r) => String(r.index)} empty="No listeners are set." columns={[
          { label: 'Port', text: (r) => Number(r.l.port), cell: (r) => <>{String(r.l.port ?? '')}{r.l.transport === 'udp' && ' UDP'}</> },
          { label: 'Address', text: (r) => r.l.ip ?? '', cell: (r) => r.l.ip ?? 'Any' },
          { label: 'For', text: (r) => PURPOSE[r.l.module ?? ''] ?? '', cell: (r) => PURPOSE[r.l.module ?? ''] ?? '' },
          { label: 'Module', text: (r) => r.l.module ?? '', cell: (r) => <code>{r.l.module}</code> },
          { label: 'Encryption', cell: (r) => (r.l.tls ? 'TLS' : r.l.starttls_required ? 'STARTTLS required' : r.l.starttls ? 'STARTTLS' : 'None set here') },
          { label: '', right: true, cell: (r) => (
            <>
              <Button kind="quiet" onClick={() => open(r.index)}>Change</Button>
              <Button kind="quiet" onClick={() => ask({
                title: `Remove the listener on port ${String(r.l.port)}?`, action: 'Remove listener', type: String(r.l.port),
                body: <>{servesApi(r.l) && <Notice tone="warn">This listener serves the ejabberd API. If the admin tool uses it, you lose access here and have to restore the file by hand.</Notice>}<p>Anything that connects through this port stops working.</p></>,
                run: () => put(listen.filter((_, i) => i !== r.index)), done: 'The listener was removed.',
              })}>Remove</Button>
            </>
          ) },
        ]} />
      )}
      {edit && (
        <FormDialog title={edit.index < 0 ? 'Add listener' : `Listener on port ${edit.port}`} submit="Save and reload" onClose={() => setEdit(null)} onSubmit={async () => {
          const rest = (edit.rest.trim() ? fromYaml(edit.rest) : {}) as Record<string, unknown> | null;
          if (rest === null || typeof rest !== 'object' || Array.isArray(rest)) throw new Error('Write the other options as "name: value" lines.');
          const before = listen[edit.index] ?? {};
          const next: Listener = {
            port: /^\d+$/.test(edit.port.trim()) ? Number(edit.port) : edit.port.trim(),
            ...(edit.ip.trim() ? { ip: edit.ip.trim() } : {}),
            ...(edit.transport !== 'tcp' || 'transport' in before ? { transport: edit.transport } : {}),
            module: edit.module,
            ...rest,
          };
          await put(edit.index < 0 ? [...listen, next] : listen.map((l, i) => (i === edit.index ? next : l)));
          toast('The listener was saved.');
        }}>
          <SelectField label="Module" value={edit.module} onChange={(module) => setEdit({ ...edit, module })} options={[...new Set([...catalog.listeners.map((l) => l.name), edit.module])].map((m) => ({ value: m, label: PURPOSE[m] ? `${PURPOSE[m]} (${m})` : m }))} />
          <TextField label="Port" value={edit.port} onChange={(port) => setEdit({ ...edit, port })} required />
          <TextField label="Address" hint={<>Leave empty for any IPv4 address. Use <code>::</code> for IPv6 and IPv4.</>} value={edit.ip} onChange={(ip) => setEdit({ ...edit, ip })} />
          <SelectField label="Transport" value={edit.transport} onChange={(transport) => setEdit({ ...edit, transport })} options={['tcp', 'udp']} />
          <Field label="Other options" hint="One per line, as in ejabberd.yml.">{(id) => <textarea id={id} className="mono" rows={8} spellCheck={false} value={edit.rest} onChange={(e) => setEdit({ ...edit, rest: e.target.value })} />}</Field>
          {info && <details><summary>{info.options.length} options for {info.name}</summary><ul className="bare">{info.options.map((o) => <li key={o.name}><code>{o.name}</code>{o.default && <span className="dim"> default {o.default}</span>}</li>)}</ul></details>}
        </FormDialog>
      )}
    </Page>
  );
}
