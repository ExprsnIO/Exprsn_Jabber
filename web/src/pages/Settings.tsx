import { Link, useSearchParams } from 'react-router';
import { useCatalog, useConfig, useSaveConfig, useSession } from '../api.ts';
import { OptionsForm } from '../options.tsx';
import type { Option } from '../types.ts';
import { ErrorNotice, Page, Tabs, useFeedback } from '../ui.tsx';
import { ConfigHint } from './Modules.tsx';

/** Shown on pages of their own. */
export const ELSEWHERE = ['modules', 'listen', 'acl', 'access_rules', 'api_permissions', 'shaper', 'shaper_rules'];

const GROUPS: [string, string, RegExp][] = [
  ['sql', 'SQL database', /^(sql_|update_sql|pgsql_)/],
  ['ldap', 'LDAP', /^ldap_/],
  ['auth', 'Sign-in', /^(auth_|anonymous_|allow_multiple|disable_sasl|extauth_|jwt_|pam_|oauth_|registration_|fqdn)/],
  ['s2s', 'Other servers', /^(s2s_|outgoing_s2s|domain_balancing)/],
  ['tls', 'Encryption', /^(c2s_|certfiles|ca_file|acme)/],
  ['log', 'Logging', /^(log|hide_sensitive)/],
  ['storage', 'Storage and cache', /^(cache_|use_cache|default_db|default_ram_db|redis_|router_|sm_|queue_|new_sql|ext_api_|rest_proxy)/],
  ['web', 'Web and captcha', /^(captcha_|websocket_|trusted_proxies)/],
];
const groupOf = (o: Option) => GROUPS.find(([, , re]) => re.test(o.name))?.[0] ?? 'general';

export function SettingsPage() {
  const { options } = useCatalog();
  const { configEnabled } = useSession();
  const config = useConfig();
  const save = useSaveConfig();
  const { toast } = useFeedback();
  const [params, setParams] = useSearchParams();
  const group = params.get('group') ?? 'general';
  const here = options.filter((o) => !ELSEWHERE.includes(o.name));
  const shown = here.filter((o) => groupOf(o) === group).sort((a, b) => Number(b.name === 'hosts') - Number(a.name === 'hosts'));
  const names = new Set(shown.map((o) => o.name));
  const known = new Set(options.map((o) => o.name));
  // Options the reference does not know are listed under General.
  const values = Object.fromEntries(Object.entries(config.data?.values ?? {}).filter(([k]) => names.has(k) || (group === 'general' && !known.has(k))));
  return (
    <Page title="Settings" intro={<>Server-wide options. Rules about who may do what are under <Link to="/access">Access rules</Link>.</>}>
      {!configEnabled && <ConfigHint />}
      <ErrorNotice error={config.error} />
      <Tabs value={group} onChange={(g) => setParams({ group: g })} tabs={[{ id: 'general', label: 'General' }, ...GROUPS.map(([id, label]) => ({ id, label }))]} />
      <OptionsForm key={group} options={shown} values={values} readOnly={!config.data} onSave={async (changes) => {
        await save.mutateAsync({ etag: config.data!.etag, changes: Object.entries(changes).map(([name, value]) => ({ path: [name], value })) });
        toast('The settings were saved. A few, such as database settings, need a restart of ejabberd.');
      }} />
    </Page>
  );
}
