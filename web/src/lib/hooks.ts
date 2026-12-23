import { useMutation, useQuery, useQueryClient, type QueryKey } from "@tanstack/react-query";
import { api } from "./api";

/** `everyMs` keeps checking for news while the page is in view. */
export const useApi = <T>(key: QueryKey, path: string | null, everyMs?: number) =>
  useQuery<T>({ queryKey: key, queryFn: () => api<T>(path!), enabled: path !== null, refetchInterval: everyMs });

/** Mutation that refreshes the given query key prefixes on success. */
export function useMut<V = void, R = unknown>(fn: (vars: V) => Promise<R>, invalidate: QueryKey[], onSuccess?: (r: R) => void) {
  const qc = useQueryClient();
  return useMutation<R, Error, V>({
    mutationFn: fn,
    onSuccess: async (r) => {
      await Promise.all(invalidate.map((k) => qc.invalidateQueries({ queryKey: k })));
      onSuccess?.(r);
    },
  });
}
