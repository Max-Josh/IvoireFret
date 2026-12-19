import type { CatalogData } from '../types.ts';

const TOKEN_STORAGE_KEY = 'ivoirefret_session_token';
let memoryToken: string | null = null;

export function getAuthToken(): string | null {
  if (memoryToken) return memoryToken;
  try {
    const stored = window.sessionStorage.getItem(TOKEN_STORAGE_KEY);
    if (stored) {
      memoryToken = stored;
      return stored;
    }
  } catch {
    // Ignore storage restriction in embedded iframes
  }
  return null;
}

export function setAuthToken(token: string | null): void {
  memoryToken = token;
  try {
    if (token) {
      window.sessionStorage.setItem(TOKEN_STORAGE_KEY, token);
    } else {
      window.sessionStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {
    // Ignore storage restriction in embedded iframes
  }
}

export async function apiFetch<T>(url: string, options?: RequestInit): Promise<T> {
  const token = getAuthToken();
  const res = await fetch(url, {
    credentials: 'include',
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options?.headers || {}),
    },
  });

  const text = await res.text();
  let data: any = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { error: text || 'Réponse serveur invalide' };
  }

  if (!res.ok) {
    if (res.status === 401 && !url.includes('/api/auth/login') && !url.includes('/api/auth/logout')) {
      setAuthToken(null);
      window.dispatchEvent(
        new CustomEvent('ivoirefret:unauthorized', {
          detail: {
            message: data.error || 'Votre session a expiré ou a été déconnectée.',
            revoked: Boolean(data.revoked),
          },
        })
      );
    }
    throw new Error(data.error || `Erreur HTTP ${res.status}`);
  }
  return data as T;
}

export function getLookupOptions(
  catalog: CatalogData | null | undefined,
  listKey: string,
  fallback: { code: string; label: string }[] = []
): { code: string; label: string }[] {
  const list = catalog?.lookups?.[listKey];
  if (Array.isArray(list) && list.length > 0) {
    return list.map(item => ({ code: item.code, label: item.label }));
  }
  return fallback;
}

export function lookupLabel(
  catalog: CatalogData | null | undefined,
  listKey: string,
  code: string | null | undefined
): string {
  if (!code) return '—';
  const match = catalog?.lookups?.[listKey]?.find(item => item.code === code);
  return match ? match.label : code;
}

export function formatXof(amount: number | null | undefined): string {
  const val = Number(amount) || 0;
  return `${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 }).format(val)} XOF`;
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat('fr-FR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
}

export const LOGISTIC_LABELS: Record<string, string> = {
  REGISTERED: 'Enregistré',
  AWAITING_PICKUP: 'En attente de collecte',
  PICKED_UP: 'Collecté',
  RECEIVED_AT_AGENCY: 'Réceptionné en agence',
  AWAITING_STORAGE: 'En attente de rangement',
  STORED: 'Stocké en entrepôt',
  PREPARING_DISPATCH: 'En préparation de départ',
  HANDED_TO_PARTNER: 'Remis au transporteur',
  IN_TRANSIT: 'En transit',
  ARRIVED_AT_DESTINATION: 'Arrivé à destination',
  OUT_FOR_DELIVERY: 'En cours de livraison',
  DELIVERY_FAILED: 'Livraison échouée',
  DELIVERED: 'Livré',
  RETURNING: 'En retour',
  RETURNED: 'Retourné',
  DAMAGED_OR_LOST: 'Endommagé / Perdu',
};

export const FINANCIAL_LABELS: Record<string, string> = {
  UNPAID: 'À régler',
  PARTIAL: 'Partiellement payé',
  PAID: 'Payé',
  POSTPAID_DUE: 'Post-paiement dû',
  REFUNDED: 'Remboursé',
};

export const DELIVERY_LABELS: Record<string, string> = {
  PENDING: 'En attente',
  READY_FOR_PICKUP: 'Prêt au retrait',
  ASSIGNED: 'Livreur affecté',
  IN_DELIVERY: 'En livraison',
  FAILED_ATTEMPT: 'Tentative échouée',
  DELIVERED: 'Remis (OTP validé)',
};

export const INVOICE_STATUS_LABELS: Record<string, string> = {
  UNPAID: 'Impayée',
  PARTIALLY_PAID: 'Partiellement payée',
  PAID: 'Payée',
  OVERDUE: 'En retard',
  CANCELLED: 'Annulée',
};

export const REQUEST_STATUS_LABELS: Record<string, string> = {
  PENDING: 'En attente',
  CONFIRMED: 'Confirmée',
  CONVERTED: 'Convertie en expédition',
  CANCELLED: 'Annulée',
};

export const MANIFEST_STATUS_LABELS: Record<string, string> = {
  CREATED: 'Créé',
  DISPATCHED: 'Remis au transporteur',
  IN_TRANSIT: 'En transit',
  ARRIVED: 'Arrivé à destination',
  COMPLETED: 'Clôturé',
};

export const DELIVERY_RECORD_STATUS_LABELS: Record<string, string> = {
  ASSIGNED: 'Livreur affecté',
  IN_PROGRESS: 'En cours de remise',
  FAILED_ATTEMPT: 'Tentative échouée',
  COMPLETED: 'Livré (OTP validé)',
  CANCELLED: 'Annulée',
};

export const CLAIM_STATUS_LABELS: Record<string, string> = {
  OPEN: 'Ouverte',
  INVESTIGATING: 'En instruction',
  RESOLVED: 'Résolue',
  REJECTED: 'Rejetée',
};

export const MOVEMENT_TYPE_LABELS: Record<string, string> = {
  INBOUND_PUTAWAY: 'Mise en rayon (entrée)',
  INTERNAL_MOVE: 'Mouvement interne',
  OUTBOUND_DISPATCH: 'Sortie pour expédition',
  DESTINATION_RECEIPT: 'Réception destination',
  PICKUP_RELEASE: 'Sortie pour livraison / retrait',
};

export function statusLabel(map: Record<string, string>, code: string | null | undefined): string {
  if (!code) return '—';
  return map[code] || code;
}

export function statusTextColor(status: string): string {
  if (['DELIVERED', 'PAID', 'RESOLVED', 'CONFIRMED', 'COMPLETED', 'CONVERTED', 'ARRIVED'].includes(status)) {
    return 'text-emerald-700';
  }
  if (['IN_TRANSIT', 'OUT_FOR_DELIVERY', 'HANDED_TO_PARTNER', 'IN_PROGRESS', 'PARTIALLY_PAID', 'PARTIAL', 'INVESTIGATING', 'DISPATCHED', 'ASSIGNED', 'PENDING'].includes(status)) {
    return 'text-amber-700';
  }
  if (['DELIVERY_FAILED', 'FAILED_ATTEMPT', 'DAMAGED_OR_LOST', 'OVERDUE', 'UNPAID', 'OPEN', 'REJECTED', 'CANCELLED'].includes(status)) {
    return 'text-red-700';
  }
  return 'text-slate-700';
}
