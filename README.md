# Exprsn Jabber

A web administration tool for [ejabberd](https://www.ejabberd.im). It covers every module, server option and API command that ejabberd 26.12 comes with: 70 modules, 180 options and 218 commands.

![The module list](docs/modules.png)

## What you can do with it

- **People:** accounts, bans, contacts, open connections, shared groups, chat rooms, announcements and access tokens.
- **Modules:** turn each one on or off, set its options with the documentation beside them, and run its commands.
- **Server:** listeners, access rules, all top-level settings, the cluster, community modules, and an editor for `ejabberd.yml` with earlier versions.
- **Tools:** a form for every API command, the server log, and a history of every change made here.

When you save a setting, the tool backs up `ejabberd.yml`, writes the change and asks ejabberd to load it. If ejabberd refuses, the old file goes back and you see why. Only the lines you changed are rewritten, except in lists such as `listen`, which are tidied as a whole. Comments stay.

## Try it with Docker

This starts ejabberd and the tool together.

```sh
cp .env.example .env        # then set ADMIN_PASSWORD
docker compose up --build
```

Open <http://localhost:8080> and sign in as `admin@localhost`. The server uses a self-signed certificate and the host name `localhost`, so change both before real use: edit `docker/ejabberd.yml` before the first start, or use the tool afterwards.

## Use it with an ejabberd you already have

You need Node.js 22.18 or newer.

1. Give your administrators access to the API in `ejabberd.yml`, then run `ejabberdctl reload_config`:

   ```yaml
   listen:
     - port: 5281
       ip: 127.0.0.1
       module: ejabberd_http
       request_handlers:
         /api: mod_http_api

   acl:
     admin:
       user:
         - admin@example.org

   api_permissions:
     "admin tool":
       from: mod_http_api
       who:
         access:
           allow:
             - acl: admin
       what:
         - "*"
         - "!stop"
         - "!start"

   modules:
     mod_http_api: {}
     mod_admin_extra: {}
     mod_muc_admin: {}
   ```

   Add these to the sections you have. ejabberd's own example file also asks for `acl: loopback` there, which works only when the tool runs on the same machine.

2. Build and start the tool:

   ```sh
   npm ci
   npm run build
   cp .env.example .env      # then set at least EJABBERD_API_URL
   npm start
   ```

`.env.example` explains every setting. Without `EJABBERD_CONFIG_PATH`, everything that uses the API works, and the module and settings pages are a read-only reference. With it, the tool needs permission to write that file.

## Security

- People sign in with their ejabberd address and password. Each command runs as that person, so `api_permissions` decides what they can do. Set `ADMIN_JIDS` to narrow it further.
- Passwords stay in the server's memory until sign-out, or 30 minutes without activity. A restart signs everyone out.
- Anyone who may run both `reload_config` and `dump_config` can read and change the whole configuration file, including database passwords, and read the log.
- The tool speaks plain HTTP and listens on `127.0.0.1`. To reach it from elsewhere, put an HTTPS proxy in front and set `TRUST_PROXY=true`.
- `data/` holds the change history and earlier versions of `ejabberd.yml`. The history hides passwords and tokens. The earlier versions are full copies, so keep the folder private.

## Limits

- It is built for and tested with ejabberd 26.12. Older versions name some arguments differently, so some commands will not work there.
- In a cluster, it changes the configuration file of one node only.
- Settings that `host_config` gives to a single host are changed in the configuration file editor.
- ejabberd reads a few options, such as database settings, only when it starts.

## Development

```sh
npm run dev         # the server on 8080 and the frontend on 5173
npm run typecheck
npm test
```

| Folder | What it holds |
| --- | --- |
| `catalog/` | The reference for modules, options and commands, generated from ejabberd |
| `server/` | The API behind the frontend: sign-in, commands, configuration, history |
| `web/` | The frontend, in React |
| `docker/` | The ejabberd used by `compose.yaml` |

`server/test/live.mjs` checks a running copy against a real ejabberd.

For a new ejabberd release, regenerate the reference from an unpacked release and check the difference:

```sh
catalog/tools/generate.sh /opt/ejabberd-26.12
```
