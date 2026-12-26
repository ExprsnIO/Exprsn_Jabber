import { useQuery } from '@tanstack/react-query';
import { lazy, Suspense, useEffect, useState } from 'react';
import { NavLink, Route, Routes, useLocation } from 'react-router';
import { api, ApiError, queryClient, SessionContext } from './api.ts';
import type { Catalog, Session } from './types.ts';
import { Button, ErrorNotice, FeedbackProvider, Loading, Notice, Page, TextField } from './ui.tsx';
import { AccessPage } from './pages/Access.tsx';
import { AnnouncePage } from './pages/Announce.tsx';
import { AuditPage } from './pages/Audit.tsx';
import { ClusterPage } from './pages/Cluster.tsx';
import { CommandPage, CommandsPage } from './pages/Commands.tsx';
import { CommunityPage } from './pages/Community.tsx';
import { Dashboard } from './pages/Dashboard.tsx';
import { GroupPage, GroupsPage } from './pages/Groups.tsx';
import { ListenersPage } from './pages/Listeners.tsx';
import { LogsPage } from './pages/Logs.tsx';
import { ModulePage, ModulesPage } from './pages/Modules.tsx';
import { RoomPage, RoomsPage } from './pages/Rooms.tsx';
import { SessionsPage } from './pages/Sessions.tsx';
import { SettingsPage } from './pages/Settings.tsx';
import { TokensPage } from './pages/Tokens.tsx';
import { UserPage, UsersPage } from './pages/Users.tsx';

const ConfigPage = lazy(() => import('./pages/Config.tsx'));

const NAV: { title: string; items: [string, string][] }[] = [
  { title: '', items: [['/', 'Overview']] },
  { title: 'People', items: [['/users', 'Accounts'], ['/sessions', 'Connections'], ['/groups', 'Shared groups'], ['/rooms', 'Rooms'], ['/announce', 'Announcements'], ['/tokens', 'Access tokens']] },
  { title: 'Server', items: [['/modules', 'Modules'], ['/community', 'Community modules'], ['/listeners', 'Listeners'], ['/access', 'Access rules'], ['/settings', 'Settings'], ['/config', 'Configuration file'], ['/cluster', 'Cluster']] },
  { title: 'Tools', items: [['/commands', 'Commands'], ['/logs', 'Server log'], ['/audit', 'Change history']] },
];

export function App() {
  const session = useQuery({
    queryKey: ['session'],
    queryFn: () => api<Session>('GET', '/session').catch((e) => { if (e instanceof ApiError && e.status === 401) return null; throw e; }),
    staleTime: Infinity,
  });
  const catalog = useQuery({ queryKey: ['catalog'], queryFn: () => api<Catalog>('GET', '/catalog'), enabled: !!session.data, staleTime: Infinity });

  if (session.data === null) return <SignIn />;
  if (session.error || catalog.error) return <main className="center"><ErrorNotice error={session.error ?? catalog.error} /></main>;
  if (!session.data || !catalog.data) return <main className="center"><Loading /></main>;
  return (
    <SessionContext.Provider value={{ session: session.data, catalog: catalog.data }}>
      <FeedbackProvider><Shell session={session.data} /></FeedbackProvider>
    </SessionContext.Provider>
  );
}

function Shell({ session }: { session: Session }) {
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  useEffect(() => { setOpen(false); window.scrollTo(0, 0); }, [pathname]);
  const signOut = async () => {
    await api('POST', '/logout').catch(() => {});
    queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== 'session' });
    queryClient.setQueryData(['session'], null);
  };
  return (
    <div className="shell">
      <a className="skip" href="#main">Skip to content</a>
      <header className="topbar">
        <Button aria-expanded={open} aria-controls="nav" onClick={() => setOpen(!open)}>Menu</Button>
        <strong>Exprsn Jabber</strong>
      </header>
      <nav id="nav" className={open ? 'open' : ''} aria-label="Main">
        <div className="brand"><img src="/icon.svg" alt="" width="28" height="28" /><strong>Exprsn Jabber</strong></div>
        {NAV.map((g) => (
          <div key={g.title} className="nav-group">
            {g.title && <h2>{g.title}</h2>}
            {g.items.map(([to, label]) => <NavLink key={to} to={to} end={to === '/'}>{label}</NavLink>)}
          </div>
        ))}
        <div className="who"><span title={session.jid}>{session.jid}</span><Button onClick={signOut}>Sign out</Button></div>
      </nav>
      <main id="main" tabIndex={-1}>
        <Suspense fallback={<Loading />}>
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/users" element={<UsersPage />} />
            <Route path="/users/:host/:user" element={<UserPage />} />
            <Route path="/sessions" element={<SessionsPage />} />
            <Route path="/groups" element={<GroupsPage />} />
            <Route path="/groups/:host/:group" element={<GroupPage />} />
            <Route path="/rooms" element={<RoomsPage />} />
            <Route path="/rooms/:jid" element={<RoomPage />} />
            <Route path="/announce" element={<AnnouncePage />} />
            <Route path="/tokens" element={<TokensPage />} />
            <Route path="/modules" element={<ModulesPage />} />
            <Route path="/modules/:name" element={<ModulePage />} />
            <Route path="/community" element={<CommunityPage />} />
            <Route path="/listeners" element={<ListenersPage />} />
            <Route path="/access" element={<AccessPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="/config" element={<ConfigPage />} />
            <Route path="/cluster" element={<ClusterPage />} />
            <Route path="/commands" element={<CommandsPage />} />
            <Route path="/commands/:name" element={<CommandPage />} />
            <Route path="/logs" element={<LogsPage />} />
            <Route path="/audit" element={<AuditPage />} />
            <Route path="*" element={<Page title="Page not found"><Notice>There is nothing at this address.</Notice></Page>} />
          </Routes>
        </Suspense>
      </main>
    </div>
  );
}

function SignIn() {
  const [jid, setJid] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  useEffect(() => { document.title = 'Sign in · Exprsn Jabber'; }, []);
  return (
    <main className="center">
      <form className="signin" onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(undefined);
        try {
          const session = await api<Session>('POST', '/login', { jid: jid.trim(), password });
          queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== 'session' });
          queryClient.setQueryData(['session'], session);
        } catch (err) {
          setError(err);
          setBusy(false);
        }
      }}>
        <img src="/icon.svg" alt="" width="44" height="44" />
        <h1>Exprsn Jabber</h1>
        <p className="dim">Sign in with an ejabberd administrator account.</p>
        <TextField label="Address" placeholder="admin@example.org" value={jid} onChange={setJid} autoComplete="username" autoCapitalize="none" spellCheck={false} required autoFocus />
        <TextField label="Password" type="password" value={password} onChange={setPassword} autoComplete="current-password" required />
        <ErrorNotice error={error} />
        <Button type="submit" kind="primary" busy={busy}>Sign in</Button>
      </form>
    </main>
  );
}
