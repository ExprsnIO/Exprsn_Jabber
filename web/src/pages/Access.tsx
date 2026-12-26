import { useCatalog, useConfig, useSaveConfig, useSession } from '../api.ts';
import { OptionsForm } from '../options.tsx';
import type { Option } from '../types.ts';
import { ErrorNotice, Notice, Page, useFeedback } from '../ui.tsx';
import { ConfigHint } from './Modules.tsx';

const KEYS = ['acl', 'access_rules', 'api_permissions', 'shaper', 'shaper_rules'];

export function AccessPage() {
  const { options } = useCatalog();
  const { configEnabled } = useSession();
  const config = useConfig();
  const save = useSaveConfig();
  const { toast } = useFeedback();
  const shown = KEYS.map((k) => options.find((o) => o.name === k)).filter((o): o is Option => !!o);
  const values = Object.fromEntries(KEYS.filter((k) => config.data && k in config.data.values).map((k) => [k, config.data!.values[k]]));
  return (
    <Page title="Access rules" intro="Who counts as an administrator, what each group of people may do, and how fast they may send.">
      {!configEnabled && <ConfigHint />}
      <ErrorNotice error={config.error} />
      <Notice tone="warn">Be careful with <code>acl</code> and <code>api_permissions</code>. A mistake there can lock you out of this tool.</Notice>
      <OptionsForm options={shown} values={values} readOnly={!config.data} onSave={async (changes) => {
        await save.mutateAsync({ etag: config.data!.etag, changes: Object.entries(changes).map(([name, value]) => ({ path: [name], value })) });
        toast('The rules were saved.');
      }} />
    </Page>
  );
}
