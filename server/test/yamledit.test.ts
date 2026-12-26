import fs from 'node:fs';
import { expect, test } from 'vitest';
import { parseConfig, setValue } from '../src/yamledit.ts';

const file = fs.readFileSync(new URL('./ejabberd.yml', import.meta.url), 'utf8');
const values = parseConfig(file).toJS();

/** The lines that differ, as [removed, added]. */
function diff(before: string, after: string): [string[], string[]] {
  const [a, b] = [before.split('\n'), after.split('\n')];
  let start = 0;
  while (start < a.length && a[start] === b[start]) start++;
  let end = 0;
  while (end < Math.min(a.length, b.length) - start && a.at(-1 - end) === b.at(-1 - end)) end++;
  return [a.slice(start, a.length - end), b.slice(start, b.length - end)];
}

test('changes only the lines of the option that was set', () => {
  expect(diff(file, setValue(file, ['modules', 'mod_ping'], { send_pings: true, ping_interval: '4 min' }))).toEqual([
    ['  mod_ping: {}'], ['  mod_ping:', '    send_pings: true', '    ping_interval: 4 min'],
  ]);
  expect(diff(file, setValue(file, ['loglevel'], 'debug'))).toEqual([['loglevel: info'], ['loglevel: debug']]);
});

test('keeps comments inside a module when one of its options changes', () => {
  const next = setValue(file, ['modules', 'mod_mam'], { ...values.modules.mod_mam, db_type: 'sql' });
  expect(diff(file, next)).toEqual([[], ['    db_type: sql']]);
});

test('adds and removes entries', () => {
  expect(diff(file, setValue(file, ['modules', 'mod_version'], undefined))[1]).toEqual([]);
  expect(diff(file, setValue(file, ['modules', 'mod_metrics'], {}))).toEqual([[], ['  mod_metrics: {}']]);
  expect(setValue('hosts:\n  - a\n', ['modules', 'mod_x'], { a: 1 })).toBe('hosts:\n  - a\nmodules:\n  mod_x:\n    a: 1\n');
  expect(setValue(file, ['nothing'], undefined)).toBe(file);
});

test('keeps the comments of list items that stay', () => {
  const text = 'listen:\n  # chat\n  - port: 1\n    module: a\n  # web\n  - port: 2\n    module: b\nhosts: [x]\n';
  const next = setValue(text, ['listen'], [{ port: 2, module: 'b' }, { port: 3, module: 'c' }]);
  expect(next).toContain('  # web\n  - port: 2');
  expect(next).toContain('port: 3');
  expect(next).not.toContain('port: 1');
  expect(next).toContain('hosts: [x]');
});

test('quotes words that YAML 1.1 would read as something else', () => {
  const next = setValue(file, ['language'], 'no');
  expect(next).toContain('language: "no"');
  expect(parseConfig(next).toJS().language).toBe('no');
});

test('refuses to guess about anchors, and reports broken files', () => {
  const text = 'a: &x {k: 1}\nmodules:\n  mod_a: *x\n';
  expect(() => setValue(text, ['modules', 'mod_a'], { k: 2 })).toThrow(/anchors/);
  expect(() => parseConfig('a: [')).toThrow();
  expect(() => parseConfig('- a')).toThrow(/option: value/);
});
