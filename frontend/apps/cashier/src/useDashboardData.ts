import { useEffect, useState } from 'react';
import { broadcastingAuthUrl, createRealtime } from '@karaoke/api-client';
import type { RealtimeStatus } from '@karaoke/api-client';
import type { Dashboard, DashboardPeriodPreset } from '@karaoke/shared';
import { useInterval, useResource } from '@karaoke/ui';
import { api, env } from './api';

export interface DashboardPeriodParams {
  period?: DashboardPeriodPreset;
  from?: string;
  to?: string;
}

export function useDashboardData(params?: DashboardPeriodParams) {
  const period = params?.period;
  const from = params?.from;
  const to = params?.to;

  const dashboard = useResource<Dashboard>(
    () => {
      if (!period || period === 'today') {
        return api.getDashboard();
      }
      return api.getDashboard({ period, from, to });
    },
    [period, from, to],
  );
  const reload = dashboard.reload;
  const [realtimeStatus, setRealtimeStatus] = useState<RealtimeStatus>('stopped');

  useEffect(() => {
    const token = api.getToken();
    if (!token) return;
    const client = createRealtime({
      wsUrl: env.localWsUrl,
      appKey: env.reverbAppKey,
      authUrl: broadcastingAuthUrl(env.localApiUrl),
      token,
      channels: ['site.monitoring'],
      onStatus: setRealtimeStatus,
      onEvent: (event) => {
        if (event.event === 'site.monitoring') reload();
      },
    });
    client.start();
    return () => client.stop();
  }, [reload]);

  useInterval(reload, realtimeStatus === 'connected' ? 30000 : 5000);

  return { ...dashboard, realtimeStatus };
}
