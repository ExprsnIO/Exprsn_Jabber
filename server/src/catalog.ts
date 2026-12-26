import fs from 'node:fs';

export interface CommandInfo {
  name: string;
  module: string;
  version: number;
  risk: 'read' | 'write' | 'danger';
  result: { name: string; type: string };
}

export class Catalog {
  readonly json: string;
  readonly ejabberd: string;
  /** ejabberd picks, per command, the newest version up to this one. */
  readonly apiVersion: number;
  readonly #commands: Map<string, CommandInfo>;

  constructor(path: string) {
    this.json = fs.readFileSync(path, 'utf8');
    const data = JSON.parse(this.json) as { ejabberd: string; commands: CommandInfo[] };
    this.ejabberd = data.ejabberd;
    this.#commands = new Map(data.commands.map((c) => [c.name, c]));
    this.apiVersion = Math.max(...data.commands.map((c) => c.version));
  }

  command(name: string): CommandInfo | undefined {
    return this.#commands.get(name);
  }
}
