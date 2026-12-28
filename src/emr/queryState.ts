import { QueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";

// Only one chart boundary owns this cache. Never persist clinical query data.
export function useChartClient() {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            retry: false,
            gcTime: 0,
            refetchOnWindowFocus: false,
            refetchOnReconnect: false,
            networkMode: "always",
          },
        },
      }),
  );
  useEffect(() => () => client.clear(), [client]);
  return client;
}
