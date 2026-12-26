export interface Arg {
  name: string;
  type: 'binary' | 'string' | 'integer' | 'atom' | 'any' | 'rescode' | 'restuple' | 'list' | 'tuple' | 'binary_or_list';
  element?: Arg;
  fields?: Arg[];
  desc?: string;
  example?: unknown;
}
export interface Command {
  name: string;
  module: string;
  version: number;
  tags: string[];
  desc: string;
  longdesc?: string;
  note?: string;
  risk: 'read' | 'write' | 'danger';
  args: Arg[];
  result: Arg;
  resultDesc?: string;
}
export interface Option {
  name: string;
  value: string;
  kind: 'boolean' | 'enum' | 'integer' | 'text' | 'yaml';
  choices?: string[];
  secret?: boolean;
  default?: string;
  desc: string;
  note?: string;
  example?: string;
  backend?: string;
  options?: Option[];
}
export interface Module {
  name: string;
  category: string;
  desc: string;
  note?: string;
  example?: string;
  depends?: { module: string; type: 'hard' | 'soft' }[];
  options: Option[];
}
export interface Listener {
  name: string;
  options: { name: string; default?: string }[];
}
export interface Catalog {
  ejabberd: string;
  shellOnly: string[];
  commands: Command[];
  modules: Module[];
  options: Option[];
  listeners: Listener[];
}
export interface Session {
  jid: string;
  allowed: string[] | null;
  configEnabled: boolean;
  configMissing: boolean;
  logsEnabled: boolean;
  catalogVersion: string;
}
export interface ConfigFile {
  path: string;
  text: string;
  etag: string;
  values: Record<string, unknown>;
  parseError?: string;
}
