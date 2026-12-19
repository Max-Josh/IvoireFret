export interface AuthUser {
  id: string;
  company_id: string;
  email: string;
  phone: string;
  first_name: string;
  last_name: string;
  account_type: 'INTERNAL' | 'CUSTOMER' | 'PARTNER';
  partner_id: string | null;
  customer_id: string | null;
  token_version?: number;
  roles: string[];
  permissions: string[];
  allowed_menus: WorkspaceTab[];
  agency_ids: string[];
  default_agency_id: string | null;
}

export interface LookupOption {
  id: string;
  list_key: string;
  code: string;
  label: string;
  description: string | null;
  sort_order: number;
  is_active: number;
}

export interface CatalogData {
  cities: { id: string; code: string; name: string }[];
  agencies: {
    id: string;
    code: string;
    name: string;
    address: string;
    phone: string;
    city_id: string;
    city_name: string;
    is_hub: number;
  }[];
  serviceTypes: {
    id: string;
    code: string;
    name: string;
    description: string;
    estimated_hours: number;
  }[];
  categories: {
    id: string;
    code: string;
    name: string;
    description: string;
    requires_fragile_handling: number;
    max_weight_kg: number;
    is_active?: number;
  }[];
  lookups?: Record<string, LookupOption[]>;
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

export interface PackageRecord {
  id: string;
  shipment_id: string;
  tracking_number: string;
  barcode_value: string;
  category_id: string;
  category_name: string;
  category_code?: string;
  description: string;
  weight_kg: number;
  length_cm: number;
  width_cm: number;
  height_cm: number;
  is_fragile: number;
  logistic_status: string;
  current_agency_id: string | null;
  current_warehouse_id: string | null;
  current_location_id: string | null;
  current_agency_name: string | null;
  current_warehouse_name: string | null;
  current_location_code: string | null;
  current_location_name: string | null;
  current_location_path: string;
  financial_status: string;
  delivery_status: string;
  shipment_tracking: string;
  delivery_mode: string;
  reception_mode: string;
  payment_timing: string;
  recipient_name: string;
  recipient_phone: string;
  recipient_address: string | null;
  sender_name: string;
  sender_ref: string;
  origin_agency_name: string;
  destination_agency_name: string;
  destination_city_name: string;
  allowed_next_statuses: string[];
  created_at: string;
  updated_at: string;
}

export type WorkspaceTab =
  | 'dashboard'
  | 'shipments'
  | 'packages'
  | 'warehouse'
  | 'transport'
  | 'deliveries'
  | 'finance'
  | 'settings';
