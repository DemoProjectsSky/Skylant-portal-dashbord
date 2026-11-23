import { QueryClient } from "@tanstack/react-query";
import { ApiError } from "./api";

/**
 * One shared cache for the whole app: identical requests made by different components are de-duplicated,
 * results are reused for 30 s, and 4xx errors are never retried (only real network/server hiccups are).
 */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      gcTime: 5 * 60_000,
      refetchOnWindowFocus: false,
      retry: (failureCount, error) => !(error instanceof ApiError && error.status >= 400 && error.status < 500) && failureCount < 2,
    },
  },
});
