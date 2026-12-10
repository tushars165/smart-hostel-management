import { useEffect, useRef } from "react";
import { useQueryClient, type QueryKey } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export interface RealtimeTableSpec {
  table: string;
  filter: string;
  event?: "*" | "INSERT" | "UPDATE" | "DELETE";
}

let nextChannelSeq = 0;

/**
 * Subscribes a unique per-effect Realtime channel to `postgres_changes` and invalidates
 * the given React Query keys. A monotonic suffix prevents Supabase from returning an
 * already-subscribed channel across StrictMode double-invokes or simultaneous mounts.
 */
export function useRealtimeInvalidation(
  topic: string | null | undefined,
  tables: readonly RealtimeTableSpec[],
  queryKeys: readonly QueryKey[],
) {
  const qc = useQueryClient();
  const tablesRef = useRef(tables);
  const keysRef = useRef(queryKeys);
  tablesRef.current = tables;
  keysRef.current = queryKeys;

  useEffect(() => {
    if (!topic) return;
    const channelName = `${topic}-${++nextChannelSeq}`;
    const invalidate = () => {
      for (const queryKey of keysRef.current) {
        void qc.invalidateQueries({ queryKey });
      }
    };

    let channel = supabase.channel(channelName);
    for (const spec of tablesRef.current) {
      channel = channel.on(
        "postgres_changes",
        { event: spec.event ?? "*", schema: "public", table: spec.table, filter: spec.filter },
        invalidate,
      );
    }
    channel.subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [topic, qc]);
}
