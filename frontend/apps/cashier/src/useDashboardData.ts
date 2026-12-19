import { useEffect, useState } from 'react';
import { broadcastingAuthUrl, createRealtime } from '@karaoke/api-client';
import type { RealtimeStatus } from '@karaoke/api-client';
import type { Dashboard } from '@karaoke/shared';
import { useInterval, useResource } from '@karaoke/ui';
import { api, env } from './api';

export function useDashboardData() {
  const dashboard = useResource<Dashboard>(() => api.getDashboard(), []);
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
