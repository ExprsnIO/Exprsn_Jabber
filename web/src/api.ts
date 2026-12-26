import { QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createContext, useContext } from 'react';
import type { Catalog, ConfigFile, Session } from './types.ts';

export class ApiError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function api<T>(method: string, path: string, body?: unknown, background = false): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: {
        'x-exprsn': '1',
        ...(background ? { 'x-background': '1' } : {}),
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  } catch {
    throw new ApiError(0, 'offline', 'Could not reach the admin tool. Check your connection.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && path !== '/login') queryClient.setQueryData(['session'], null);
    throw new ApiError(res.status, data.code ?? 'error', data.message ?? `The request failed (${res.status}).`);
  }
  return data as T;
}

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 5_000,
      refetchOnWindowFocus: false,
      retry: (n, err) => n < 1 && !(err instanceof ApiError && err.status > 0 && err.status < 500),
    },
  },
});

export type Args = Record<string, unknown>;

export async function run<T = unknown>(name: string, args: Args = {}, background = false): Promise<T> {
  return (await api<{ result: T }>('POST', `/commands/${name}`, args, background)).result;
}

/** Reads something from ejabberd. */
export function useCommand<T>(name: string, args: Args = {}, opts: { enabled?: boolean; poll?: number } = {}) {
  const allowed = useCan()(name);
  return useQuery({
    queryKey: ['cmd', name, args],
    queryFn: () => run<T>(name, args, opts.poll !== undefined),
    enabled: allowed && opts.enabled !== false,
    refetchInterval: opts.poll,
  });
}

/** Changes something in ejabberd, then reloads whatever is on screen. */
export function useRun() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ name, args }: { name: string; args?: Args }) => run(name, args),
    onSettled: () => client.invalidateQueries({ queryKey: ['cmd'] }),
  });
}

export function useConfig() {
  const { configEnabled } = useSession();
  return useQuery({ queryKey: ['config'], queryFn: () => api<ConfigFile>('GET', '/config'), enabled: configEnabled });
}

export function useSaveConfig() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: { text: string; etag: string } | { changes: { path: string[]; value?: unknown }[]; etag: string }) =>
      api<ConfigFile>('PUT', 'text' in body ? '/config' : '/config/values', body),
    onSuccess: (config) => {
      client.setQueryData(['config'], config);
      void client.invalidateQueries({ queryKey: ['config-backups'] });
      void client.invalidateQueries({ queryKey: ['session'] });
      void client.invalidateQueries({ queryKey: ['cmd'] });
    },
  });
}

export const SessionContext = createContext<{ session: Session; catalog: Catalog } | null>(null);

function useContextValue() {
  const value = useContext(SessionContext);
  if (!value) throw new Error('Used outside a session');
  return value;
}
export const useSession = () => useContextValue().session;
export const useCatalog = () => useContextValue().catalog;

/** Tells whether ejabberd lets this account run a command right now. */
export function useCan(): (name: string) => boolean {
  const { allowed } = useSession();
  return (name) => allowed === null || allowed.includes(name);
}
