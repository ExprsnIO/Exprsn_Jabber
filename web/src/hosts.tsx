import { useSearchParams } from 'react-router';
import { useCommand } from './api.ts';
import { SelectField } from './ui.tsx';

/** The virtual host the page is about, kept in the address so links and Back work. */
export function useHost() {
  const [params, setParams] = useSearchParams();
  const hosts = useCommand<string[]>('registered_vhosts').data ?? [];
  const host = params.get('host') ?? hosts[0] ?? '';
  return { host, hosts, setHost: (h: string) => setParams({ host: h }, { replace: true }) };
}

export function HostPicker({ host, hosts, setHost }: ReturnType<typeof useHost>) {
  return hosts.length > 1 || (host && !hosts.includes(host))
    ? <SelectField label="Host" value={host} onChange={setHost} options={hosts.includes(host) ? hosts : [host, ...hosts]} />
    : null;
}
