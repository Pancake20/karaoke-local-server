export interface PublicPlan {
  id: string;
  name: string;
  max_rooms: number;
  price_monthly: number;
  features: string[];
}

export const PUBLIC_PLANS_PATH = '/api/cloud/plans/public';

function readCloudApiBase(): string {
  const value = import.meta.env.VITE_CLOUD_API_URL;
  return typeof value === 'string' ? value.trim().replace(/\/+$/, '') : '';
}

export function publicPlansUrl(): string {
  return `${readCloudApiBase()}${PUBLIC_PLANS_PATH}`;
}

function isPublicPlan(value: unknown): value is PublicPlan {
  if (typeof value !== 'object' || value === null) return false;
  const plan = value as Record<string, unknown>;

  return (
    typeof plan.id === 'string' &&
    typeof plan.name === 'string' &&
    typeof plan.max_rooms === 'number' &&
    Number.isFinite(plan.max_rooms) &&
    typeof plan.price_monthly === 'number' &&
    Number.isFinite(plan.price_monthly) &&
    Array.isArray(plan.features) &&
    plan.features.every((feature) => typeof feature === 'string')
  );
}

export async function fetchPublicPlans(signal?: AbortSignal): Promise<PublicPlan[]> {
  const response = await fetch(publicPlansUrl(), {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal,
  });

  if (!response.ok) {
    throw new Error(`Public plans request failed with ${response.status}`);
  }

  const payload: unknown = await response.json();
  if (!Array.isArray(payload) || !payload.every(isPublicPlan)) {
    throw new Error('Public plans response has an unexpected shape');
  }

  return payload;
}

const rupiahFormatter = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 });

export function formatRupiah(amount: number): string {
  return `Rp ${rupiahFormatter.format(Math.round(amount))}`;
}
