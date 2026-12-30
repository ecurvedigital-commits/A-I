import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, retryOffline } from '../api/client';
import type { AppInfo, Code, Me, Member, TokenColumn } from '../api/types';
import { useToast } from '../components/Feedback';

/** Reads from the API. The address is also the cache key. */
export const useApi = <T>(url: string | null) =>
  useQuery({ queryKey: [url], queryFn: () => api.get<T>(url!), enabled: url !== null });

/** Runs an action, shows the result, and refreshes everything on the page. */
export function useAction<V = void, R = unknown>(run: (value: V) => Promise<R>, success?: string, onDone?: (result: R) => void) {
  const client = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: run,
    onSuccess: (result) => { if (success) toast(success, 'success'); onDone?.(result); },
    onError: (err: Error) => toast(err.message, 'error'),
    onSettled: () => client.invalidateQueries(),
  });
}
/** Deletes a record and leaves its page. Everything is refreshed except what belonged to the deleted record. */
export function useDelete<V = void>(id: string, run: (value: V) => Promise<unknown>, success: string, onDone: () => void) {
  const client = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: run,
    onSuccess: () => { toast(success, 'success'); onDone(); void client.invalidateQueries({ predicate: (q) => !String(q.queryKey[0]).includes(id) }); },
    onError: (err: Error) => toast(err.message, 'error'),
  });
}
export const useMe = () => useQuery({ queryKey: ['/auth/me'], queryFn: () => api.get<Me>('/auth/me'), retry: retryOffline, refetchInterval: false });
export const useIsAdmin = () => useMe().data?.user.role === 'ADMIN';
export const useAppInfo = () => useApi<AppInfo>('/app-info').data;
export const useCodes = () => useApi<Code[]>('/codes').data ?? [];
/** The columns of the token sheet, in their order. Undefined until they are loaded. */
export const useTokenColumns = () => useApi<TokenColumn[]>('/token-columns').data;
/** The numbered work folders inside DPR and GFC. Empty for projects without them. */
export const useFolders = (projectId: string) => useApi<string[]>(`/projects/${projectId}/folders`);
/** GFC opens when every DPR task of the project is completed. */
export const useStage = (projectId: string) => useApi<{ total: number; completed: number; gfcOpen: boolean }>(`/projects/${projectId}/stage`);
export const useMembers = (projectId: string | undefined) => useApi<Member[]>(projectId ? `/members/${projectId}` : null).data ?? [];
