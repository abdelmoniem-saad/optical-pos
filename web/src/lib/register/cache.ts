import { QueryClient } from '@tanstack/react-query'

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: { networkMode: 'always', retry: false, staleTime: Infinity, refetchOnReconnect: false },
    mutations: { networkMode: 'always', retry: false, gcTime: 0 },
  },
})
