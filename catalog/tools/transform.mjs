// Turns the raw dump from exprsn_catalog.erl into the catalog the app reads.
import fs from 'node:fs';

const [, , input, output] = process.argv;
const raw = JSON.parse(fs.readFileSync(input, 'utf8'));

/** ejabberd's asciidoc-flavoured docs -> links, `code` and **bold** only. */
export function markup(s = '') {
  return s
    .replace(/_`([^`|]*)\|([^`]*)`_/g, '$2')
    .replace(/_`([^`]*)`_/g, '`$1`')
    .replace(/pass:\[([^\]]*)\]/g, '$1')
    .replace(/\(def:([^)]*)\)/g, '$1')
    .replace(/^def:[^\n]*\n+: [^\n]*\n+/, '') // Glossary entries
    .replace(/(https?:\/\/[^\s[\]]+)\[([^\]]+)\]/g, '[$2]($1)')
    .replace(/(^|[\s(\[])'([^'\n]+?)'(?=$|[\s.,;:)\]])/g, '$1`$2`')
    .replace(/\bNOTE: /g, '**Note:** ')
    .trim();
}

const enumToken = /^[a-z][a-z0-9_]*$/;
function kindOf(value) {
  const v = value.trim();
  if (/^(true \| false|false \| true|boolean\(\))$/.test(v)) return { kind: 'boolean' };
  if (/^[[{]|^list\(|^List of|^Options$|^Sender:/.test(v)) return { kind: 'yaml' };
  const parts = v.split('|').map((p) => p.trim()).filter(Boolean);
  if (parts.some((p) => /^[[{]/.test(p))) return { kind: 'yaml' };
  const words = parts.filter((p) => enumToken.test(p));
  if (parts.length > 0 && words.length === parts.length) return { kind: 'enum', choices: words };
  if (/^(Number|Size|Length|Days|Depth|Port|Percent|MaxSubs|integer\(\)|pos_integer\(\)|\d+\.\.\d+)$/.test(v)) return { kind: 'integer' };
  if (/^(Access|AccessName|Shaper|Permission|vCard|Access Rule Name|Filter)$/.test(v) || v === '') return { kind: 'yaml' };
  return { kind: 'text', ...(words.length ? { choices: words } : {}) };
}

function duration(ms) {
  for (const [unit, n] of [['day', 864e5], ['hour', 36e5], ['minute', 6e4], ['second', 1e3]]) {
    if (ms >= n && ms % n === 0) return `${ms / n} ${unit}${ms === n ? '' : 's'}`;
  }
  return `${ms} ms`;
}

function defaultOf(term, value) {
  if (term == null || term.startsWith('#Fun')) return undefined;
  if (term === '[]' || term === '#{}' || term === '') return 'empty';
  if (/timeout\(\)/.test(value) && /^[1-9]\d*$/.test(term)) return duration(Number(term));
  return /^[\w.:/@-]+$/.test(term) ? term : undefined;
}

const option = (defaults) => (o) => {
  const def = defaults[o.name];
  return {
    name: o.name,
    value: o.value,
    ...kindOf(o.value),
    ...(/password|secret|jwt_key/.test(o.name) && !/format|types|hash/.test(o.name) ? { secret: true } : {}),
    ...(defaultOf(def, o.value) !== undefined ? { default: defaultOf(def, o.value) } : {}),
    desc: markup(o.desc),
    ...(o.note ? { note: o.note } : {}),
    ...(o.example ? { example: o.example } : {}),
    ...(o.options.length ? { options: o.options.map(option({})) } : {}),
  };
};
const byName = (a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);

// --- commands -------------------------------------------------------------
const READ = /^(get_|list_|count_|check_|connected_|user_|status|stats|registered_|incoming_|outgoing_|muc_online|muc_get|rooms_(empty|unused)_list|srg_(get|list)|oauth_list|num_|resource_num|announce_motd_get|modules_(available|installed)|module_check|mnesia_(info|list|table_info|table_details)|commands_allowed|update_list|export_db_status|import_db_status|delete_old_\w+_status|private_get|echo|print_sql)/;
const DANGER = /^(delete_|destroy_|remove_|rooms_(empty|unused)_destroy|unregister|stop|restart|halt|restore|load$|import_|install_fallback|leave_cluster|join_cluster|evacuate|mnesia_(change|table_clear|table_destroy|table_change)|kick_users|module_(uninstall|install|upgrade)|srg_delete|update$|update_sql|revoke_certificate|convert_to_scram|process_rosteritems|announce_send|set_master|ban_account)/;

const versions = new Map();
for (const c of raw.commands) {
  if (!versions.has(c.name)) versions.set(c.name, []);
  versions.get(c.name).push(c);
}
const commands = [...versions.values()].map((list) => {
  list.sort((a, b) => a.version - b.version);
  // Unset fields are inherited from the previous version.
  const c = list.reduce((prev, cur) => {
    const m = { ...prev };
    for (const [k, v] of Object.entries(cur)) {
      const unset = v === null || v === '' || (k === 'tags' && v.length === 0);
      if (!unset || !(k in m)) m[k] = v;
    }
    return m;
  }, {});
  // ejabberd puts the account in front of the arguments of "user" commands.
  if (c.policy === 'user' && !(c.args?.[0]?.name === 'user' && c.args?.[1]?.name === 'host')) {
    c.args = [{ name: 'user', type: 'binary' }, { name: 'host', type: 'binary' }, ...(c.args ?? [])];
    if (c.args_desc) c.args_desc = ['User name', 'Server host', ...c.args_desc];
    if (c.args_example) c.args_example = ['user1', 'localhost', ...c.args_example];
  }
  const tags = c.tags.filter((t) => !/^v\d+$/.test(t));
  return {
    name: c.name,
    module: c.module,
    version: c.version,
    tags,
    desc: markup(c.desc),
    ...(c.longdesc ? { longdesc: markup(c.longdesc) } : {}),
    ...(c.note ? { note: c.note } : {}),
    risk: READ.test(c.name) ? 'read' : DANGER.test(c.name) ? 'danger' : 'write',
    args: (c.args ?? []).map((a, i) => ({
      ...a,
      ...(c.args_desc?.[i] ? { desc: markup(c.args_desc[i]) } : {}),
      ...(c.args_example?.[i] != null ? { example: c.args_example[i] } : {}),
    })),
    result: c.result ?? { name: 'res', type: 'rescode' },
    ...(c.result_desc ? { resultDesc: markup(c.result_desc) } : {}),
  };
})
  // Internal commands are refused over HTTP; ejabberdctl ones only make sense in a shell.
  .filter((c) => !c.tags.includes('internal') && !c.tags.includes('ejabberdctl'))
  .sort(byName);

// --- modules --------------------------------------------------------------
const CATEGORIES = [
  ['Group chat', /^mod_(muc|mix)/],
  ['Messages and archive', /^mod_(mam|offline|carboncopy|stream_mgmt|client_state|push|announce|multicast|service_log)/],
  ['Accounts and sign-in', /^mod_(register|invites|auth_fast|legacy_auth|scram_upgrade|last|private|providers)/],
  ['Contacts and profiles', /^mod_(roster|shared_roster|vcard|avatar|blocking|privacy|pres_counter)/],
  ['Spam and abuse', /^mod_(antispam|block_strangers|fail2ban)/],
  ['Web and HTTP', /^mod_(http|bosh|conversejs|host_meta)/],
  ['Gateways and protocols', /^mod_(mqtt|matrix|sip|stun|proxy65|delegation|privilege|s2s)/],
  ['Publish and subscribe', /^mod_(pubsub|caps)/],
  ['Administration', /^mod_(admin|adhoc|configure|metrics|stats)/],
];
const modules = raw.modules.filter((m) => m.desc).map((m) => {
  // Storage back ends (mod_vcard_ldap...) document only their extra options.
  const backends = raw.modules.filter((b) => !b.desc && b.name.startsWith(`${m.name}_`));
  return {
    name: m.name,
    category: CATEGORIES.find(([, re]) => re.test(m.name))?.[0] ?? 'Protocol basics',
    desc: markup(m.desc),
    ...(m.note ? { note: m.note } : {}),
    ...(m.example ? { example: m.example } : {}),
    ...(m.depends.length ? { depends: m.depends } : {}),
    options: [
      ...m.options.map(option(m.defaults)),
      ...backends.flatMap((b) => b.options
        .filter((o) => !m.options.some((x) => x.name === o.name))
        .map((o) => ({ ...option(b.defaults)(o), backend: b.name.slice(m.name.length + 1) }))),
    ].sort(byName),
  };
}).sort(byName);

const listeners = [
  ...raw.listeners.filter((l) => !['ejabberd_listener', 'mod_proxy65_stream'].includes(l.name)),
].map((l) => ({
  name: l.name,
  options: Object.entries(l.defaults).map(([name, term]) => ({
    name,
    ...(defaultOf(term, '') !== undefined ? { default: defaultOf(term, '') } : {}),
  })).sort(byName),
})).sort(byName);

const catalog = {
  ejabberd: raw.version,
  shellOnly: [...versions.keys()].filter((n) => !commands.some((c) => c.name === n)).sort(),
  commands,
  modules,
  options: raw.options.map(option(raw.option_defaults)).sort(byName),
  listeners,
};
fs.writeFileSync(output, `${JSON.stringify(catalog, null, 1)}\n`);
console.log(`ejabberd ${raw.version}: ${commands.length} commands, ${modules.length} modules, ${catalog.options.length} options, ${listeners.length} listeners`);
