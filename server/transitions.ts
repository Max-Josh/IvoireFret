import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { db } from './db.ts';

export const LOGISTIC_STATUS_LABELS: Record<string, string> = {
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

// Strict transition rules: prevents jumping directly from REGISTERED to DELIVERED
export const ALLOWED_TRANSITIONS: Record<string, string[]> = {
  REGISTERED: ['AWAITING_PICKUP', 'RECEIVED_AT_AGENCY', 'DAMAGED_OR_LOST'],
  AWAITING_PICKUP: ['PICKED_UP', 'RECEIVED_AT_AGENCY', 'DAMAGED_OR_LOST'],
  PICKED_UP: ['RECEIVED_AT_AGENCY', 'DAMAGED_OR_LOST'],
  RECEIVED_AT_AGENCY: ['AWAITING_STORAGE', 'STORED', 'PREPARING_DISPATCH', 'DAMAGED_OR_LOST'],
  AWAITING_STORAGE: ['STORED', 'PREPARING_DISPATCH', 'DAMAGED_OR_LOST'],
  STORED: ['PREPARING_DISPATCH', 'HANDED_TO_PARTNER', 'OUT_FOR_DELIVERY', 'DAMAGED_OR_LOST'],
  PREPARING_DISPATCH: ['HANDED_TO_PARTNER', 'STORED', 'DAMAGED_OR_LOST'],
  HANDED_TO_PARTNER: ['IN_TRANSIT', 'ARRIVED_AT_DESTINATION', 'DAMAGED_OR_LOST'],
  IN_TRANSIT: ['ARRIVED_AT_DESTINATION', 'RETURNING', 'DAMAGED_OR_LOST'],
  ARRIVED_AT_DESTINATION: ['STORED', 'OUT_FOR_DELIVERY', 'RETURNING', 'DAMAGED_OR_LOST'],
  OUT_FOR_DELIVERY: ['DELIVERED', 'DELIVERY_FAILED', 'RETURNING', 'DAMAGED_OR_LOST'],
  DELIVERY_FAILED: ['OUT_FOR_DELIVERY', 'STORED', 'RETURNING', 'DAMAGED_OR_LOST'],
  DELIVERED: [],
  RETURNING: ['RETURNED'],
  RETURNED: [],
  DAMAGED_OR_LOST: [],
};

export function canTransition(fromStatus: string, toStatus: string): boolean {
  const allowed = ALLOWED_TRANSITIONS[fromStatus] || [];
  return allowed.includes(toStatus);
}

/**
 * Atomic transactional sequence generator: e.g. EXP-SP-2026-000001
 */
export function nextSequence(prefix: string, agencyCode?: string): string {
  const year = new Date().getFullYear();
  const key = agencyCode ? `${prefix}-${agencyCode}-${year}` : `${prefix}-${year}`;

  const row = db.prepare('SELECT last_value FROM sequences WHERE seq_key = ?').get(key) as { last_value: number } | undefined;
  let nextVal = 1;
  if (row) {
    nextVal = row.last_value + 1;
    db.prepare('UPDATE sequences SET last_value = ? WHERE seq_key = ?').run(nextVal, key);
  } else {
    db.prepare('INSERT INTO sequences (seq_key, last_value) VALUES (?, ?)').run(key, nextVal);
  }
  const padded = String(nextVal).padStart(6, '0');
  return `${key}-${padded}`;
}

export interface QuoteInput {
  originCityId: string;
  destinationCityId: string;
  serviceTypeId: string;
  categoryId?: string | null;
  totalWeightKg: number;
  insuranceOpted: boolean;
  declaredValueXof: number;
}

export interface QuoteResult {
  found: boolean;
  ruleId: string | null;
  ruleName: string;
  basePriceXof: number;
  weightChargeXof: number;
  baseTariffXof: number;
  insuranceRatePercent: number;
  insuranceFeeXof: number;
  totalAmountXof: number;
  maxCoverageXof: number;
}

export function calculateQuote(input: QuoteInput): QuoteResult {
  const weight = Math.max(0.1, Number(input.totalWeightKg) || 0.1);
  // Look for category-specific rule first, then general route+service rule
  let rule = input.categoryId
    ? (db.prepare(`
        SELECT * FROM pricing_rules
        WHERE origin_city_id = ? AND destination_city_id = ? AND service_type_id = ? AND category_id = ? AND is_active = 1
        LIMIT 1
      `).get(input.originCityId, input.destinationCityId, input.serviceTypeId, input.categoryId) as Record<string, any> | undefined)
    : undefined;

  if (!rule) {
    rule = db.prepare(`
      SELECT * FROM pricing_rules
      WHERE origin_city_id = ? AND destination_city_id = ? AND service_type_id = ? AND category_id IS NULL AND is_active = 1
      LIMIT 1
    `).get(input.originCityId, input.destinationCityId, input.serviceTypeId) as Record<string, any> | undefined;
  }

  // Fallback for same-city local delivery
  if (!rule && input.originCityId === input.destinationCityId) {
    const basePriceXof = 1500;
    const weightChargeXof = Math.round(weight * 200);
    const baseTariffXof = basePriceXof + weightChargeXof;
    const insuranceRatePercent = 1.5;
    const insuranceFeeXof = input.insuranceOpted
      ? Math.max(500, Math.round((Math.min(input.declaredValueXof, 5000000) * insuranceRatePercent) / 100))
      : 0;
    return {
      found: true,
      ruleId: null,
      ruleName: 'Tarif Urbain Local',
      basePriceXof,
      weightChargeXof,
      baseTariffXof,
      insuranceRatePercent,
      insuranceFeeXof,
      totalAmountXof: baseTariffXof + insuranceFeeXof,
      maxCoverageXof: 5000000,
    };
  }

  if (!rule) {
    return {
      found: false,
      ruleId: null,
      ruleName: 'Aucun tarif configuré pour ce trajet/service',
      basePriceXof: 0,
      weightChargeXof: 0,
      baseTariffXof: 0,
      insuranceRatePercent: 0,
      insuranceFeeXof: 0,
      totalAmountXof: 0,
      maxCoverageXof: 0,
    };
  }

  const basePriceXof = Number(rule.base_price_xof);
  const weightChargeXof = Math.round(weight * Number(rule.price_per_kg_xof));
  const baseTariffXof = basePriceXof + weightChargeXof;
  const insRate = Number(rule.insurance_rate_percent);
  const maxCov = Number(rule.insurance_max_coverage_xof);
  const coveredVal = Math.min(Math.max(0, Number(input.declaredValueXof) || 0), maxCov);
  const insuranceFeeXof = input.insuranceOpted
    ? Math.max(Number(rule.insurance_min_fee_xof), Math.round((coveredVal * insRate) / 100))
    : 0;

  return {
    found: true,
    ruleId: rule.id,
    ruleName: rule.name,
    basePriceXof,
    weightChargeXof,
    baseTariffXof,
    insuranceRatePercent: insRate,
    insuranceFeeXof,
    totalAmountXof: baseTariffXof + insuranceFeeXof,
    maxCoverageXof: maxCov,
  };
}

function resolveOtpSecret(): string {
  const fromEnv = process.env.OTP_HMAC_SECRET?.trim() || process.env.SESSION_SECRET?.trim();
  if (fromEnv && fromEnv.length >= 16) return fromEnv;
  const dataDir = path.resolve(process.cwd(), 'data');
  if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
  const secretFile = path.join(dataDir, '.otp-secret');
  if (fs.existsSync(secretFile)) {
    const stored = fs.readFileSync(secretFile, 'utf8').trim();
    if (stored.length >= 32) return stored;
  }
  const generated = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(secretFile, generated, { mode: 0o600 });
  return generated;
}

const OTP_HMAC_SECRET = resolveOtpSecret();

export function generateOtpCode(): string {
  return String(crypto.randomInt(100000, 999999));
}

export function hashOtp(packageId: string, otpCode: string): string {
  return crypto.createHmac('sha256', OTP_HMAC_SECRET).update(`${packageId}:${otpCode.trim()}`).digest('hex');
}

export function getLocationPath(locationId: string | null): string {
  if (!locationId) return '';
  const chain: string[] = [];
  let currentId: string | null = locationId;
  let guard = 0;
  while (currentId && guard < 10) {
    const row = db.prepare('SELECT id, parent_id, code, name FROM storage_locations WHERE id = ?').get(currentId) as
      | { id: string; parent_id: string | null; code: string; name: string }
      | undefined;
    if (!row) break;
    chain.unshift(`${row.name} (${row.code})`);
    currentId = row.parent_id;
    guard++;
  }
  return chain.join(' → ');
}
