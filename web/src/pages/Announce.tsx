import { useState } from 'react';
import { useCommand, useRun } from '../api.ts';
import { HostPicker, useHost } from '../hosts.tsx';
import { Button, Field, Needs, Page, Section, SelectField, TextField, useFeedback } from '../ui.tsx';

const TARGETS = [
  { value: 'announce_send_online', label: 'Everyone who is online now' },
  { value: 'announce_send_all', label: 'Every account, including offline ones' },
  { value: 'announce_motd_update', label: 'Message of the day, shown at the next sign-in' },
  { value: 'announce_motd_set_online', label: 'Message of the day, also sent to everyone online' },
];

export function AnnouncePage() {
  const picker = useHost();
  const { host } = picker;
  const [target, setTarget] = useState(TARGETS[0]!.value);
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const exec = useRun();
  const { ask, toast } = useFeedback();
  const motd = useCommand<{ subject: string; body: string }>('announce_motd_get', { host }, { enabled: !!host });
  return (
    <Page title="Announcements" intro="Send a message to the people on a host.">
      <Needs command="announce_send_online">
        <form className="narrow" onSubmit={(e) => {
          e.preventDefault();
          ask({
            title: 'Send this announcement?', action: 'Send',
            body: <><p>{TARGETS.find((t) => t.value === target)!.label}, on {host}.</p><blockquote><strong>{subject}</strong><br />{body}</blockquote></>,
            run: () => exec.mutateAsync({ name: target, args: { host, subject, body } }).then(() => { setSubject(''); setBody(''); }), done: 'The announcement was sent.',
          });
        }}>
          <HostPicker {...picker} />
          <SelectField label="Send to" value={target} onChange={setTarget} options={TARGETS} />
          <TextField label="Subject" value={subject} onChange={setSubject} />
          <Field label="Message">{(id) => <textarea id={id} rows={5} value={body} onChange={(e) => setBody(e.target.value)} required />}</Field>
          <Button type="submit" kind="primary">Send announcement</Button>
        </form>
        {motd.data?.body && (
          <Section title="Message of the day" actions={<Button onClick={() => exec.mutate({ name: 'announce_motd_delete', args: { host } }, { onSuccess: () => toast('The message of the day was removed.'), onError: (e) => toast(e.message, 'error') })}>Remove</Button>}>
            <blockquote><strong>{motd.data.subject}</strong><br />{motd.data.body}</blockquote>
          </Section>
        )}
      </Needs>
    </Page>
  );
}
