import Database from 'better-sqlite3';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const dataDir = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const dbPath = path.join(dataDir, 'ivoirefret.db');
export const db = new Database(dbPath);

db.pragma('foreign_keys = ON');
db.pragma('journal_mode = WAL');

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${hash}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, originalHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const original = Buffer.from(originalHex, 'hex');
  if (derived.length !== original.length) return false;
  return crypto.timingSafeEqual(derived, original);
}

export function uuid(): string {
  return crypto.randomUUID();
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function initSchema(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS companies (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      legal_name TEXT NOT NULL,
      registration_number TEXT,
      currency TEXT NOT NULL DEFAULT 'XOF',
      timezone TEXT NOT NULL DEFAULT 'Africa/Abidjan',
      phone TEXT,
      email TEXT,
      address TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS countries (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL REFERENCES companies(id),
      code TEXT NOT NULL,
      name TEXT NOT NULL,
      phone_code TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS cities (
      id TEXT PRIMARY KEY,
      country_id TEXT NOT NULL REFERENCES countries(id),
      code TEXT NOT NULL,
      name TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS zones (
      id TEXT PRIMARY KEY,
      city_id TEXT NOT NULL REFERENCES cities(id),
      code TEXT NOT NULL,
      name TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS agencies (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL REFERENCES companies(id),
      city_id TEXT NOT NULL REFERENCES cities(id),
      zone_id TEXT REFERENCES zones(id),
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      address TEXT NOT NULL,
      phone TEXT NOT NULL,
      email TEXT,
      is_hub INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS warehouses (
      id TEXT PRIMARY KEY,
      agency_id TEXT NOT NULL REFERENCES agencies(id),
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      description TEXT,
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS storage_locations (
      id TEXT PRIMARY KEY,
      warehouse_id TEXT NOT NULL REFERENCES warehouses(id),
      parent_id TEXT REFERENCES storage_locations(id),
      code TEXT NOT NULL,
      name TEXT NOT NULL,
      location_type TEXT NOT NULL,
      max_capacity INTEGER NOT NULL DEFAULT 50,
      max_weight_kg REAL NOT NULL DEFAULT 500,
      current_count INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      notes TEXT,
      UNIQUE(warehouse_id, code)
    );

    CREATE TABLE IF NOT EXISTS service_types (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL REFERENCES companies(id),
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      description TEXT,
      estimated_hours INTEGER NOT NULL DEFAULT 24,
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS package_categories (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL REFERENCES companies(id),
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      description TEXT,
      requires_fragile_handling INTEGER NOT NULL DEFAULT 0,
      max_weight_kg REAL NOT NULL DEFAULT 100,
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS company_settings (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL REFERENCES companies(id),
      setting_key TEXT NOT NULL UNIQUE,
      setting_value_json TEXT NOT NULL,
      description TEXT,
      updated_at TEXT NOT NULL,
      updated_by TEXT
    );

    CREATE TABLE IF NOT EXISTS partners (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL REFERENCES companies(id),
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      partner_type TEXT NOT NULL,
      contact_name TEXT NOT NULL,
      phone TEXT NOT NULL,
      email TEXT,
      cities_covered TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS customers (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL REFERENCES companies(id),
      reference TEXT NOT NULL UNIQUE,
      customer_type TEXT NOT NULL,
      full_name TEXT NOT NULL,
      company_name TEXT,
      tax_id TEXT,
      phone TEXT NOT NULL,
      email TEXT,
      city_id TEXT REFERENCES cities(id),
      address TEXT NOT NULL,
      payment_terms TEXT NOT NULL DEFAULT 'PREPAID',
      credit_limit_xof REAL NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS roles (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL REFERENCES companies(id),
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      description TEXT,
      is_system INTEGER NOT NULL DEFAULT 1,
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS permissions (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      module TEXT NOT NULL,
      description TEXT
    );

    CREATE TABLE IF NOT EXISTS role_permissions (
      role_id TEXT NOT NULL REFERENCES roles(id),
      permission_id TEXT NOT NULL REFERENCES permissions(id),
      PRIMARY KEY (role_id, permission_id)
    );

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL REFERENCES companies(id),
      email TEXT NOT NULL UNIQUE,
      phone TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      first_name TEXT NOT NULL,
      last_name TEXT NOT NULL,
      account_type TEXT NOT NULL CHECK(account_type IN ('INTERNAL','CUSTOMER','PARTNER')),
      partner_id TEXT REFERENCES partners(id),
      customer_id TEXT REFERENCES customers(id),
      is_active INTEGER NOT NULL DEFAULT 1,
      token_version INTEGER NOT NULL DEFAULT 1,
      force_logout_reason TEXT,
      last_login_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_roles (
      user_id TEXT NOT NULL REFERENCES users(id),
      role_id TEXT NOT NULL REFERENCES roles(id),
      assigned_at TEXT NOT NULL,
      PRIMARY KEY (user_id, role_id)
    );

    CREATE TABLE IF NOT EXISTS user_agencies (
      user_id TEXT NOT NULL REFERENCES users(id),
      agency_id TEXT NOT NULL REFERENCES agencies(id),
      is_default INTEGER NOT NULL DEFAULT 0,
      assigned_at TEXT NOT NULL,
      PRIMARY KEY (user_id, agency_id)
    );

    CREATE TABLE IF NOT EXISTS lookup_options (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL REFERENCES companies(id),
      list_key TEXT NOT NULL,
      code TEXT NOT NULL,
      label TEXT NOT NULL,
      description TEXT,
      sort_order INTEGER NOT NULL DEFAULT 10,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      UNIQUE(list_key, code)
    );

    CREATE TABLE IF NOT EXISTS app_menus (
      menu_key TEXT PRIMARY KEY,
      label TEXT NOT NULL,
      description TEXT,
      sort_order INTEGER NOT NULL DEFAULT 10,
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS role_menus (
      role_id TEXT NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
      menu_key TEXT NOT NULL REFERENCES app_menus(menu_key) ON DELETE CASCADE,
      PRIMARY KEY (role_id, menu_key)
    );

    CREATE TABLE IF NOT EXISTS user_menu_overrides (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      menu_key TEXT NOT NULL REFERENCES app_menus(menu_key) ON DELETE CASCADE,
      is_allowed INTEGER NOT NULL DEFAULT 1,
      PRIMARY KEY (user_id, menu_key)
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL REFERENCES companies(id),
      user_id TEXT,
      user_name TEXT,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT,
      old_values_json TEXT,
      new_values_json TEXT,
      ip_address TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS shipment_requests (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL REFERENCES companies(id),
      request_number TEXT NOT NULL UNIQUE,
      customer_id TEXT REFERENCES customers(id),
      requester_name TEXT NOT NULL,
      requester_phone TEXT NOT NULL,
      origin_agency_id TEXT NOT NULL REFERENCES agencies(id),
      destination_city_id TEXT NOT NULL REFERENCES cities(id),
      reception_mode TEXT NOT NULL,
      delivery_mode TEXT NOT NULL,
      pickup_address TEXT,
      pickup_date TEXT,
      pickup_slot TEXT,
      recipient_name TEXT NOT NULL,
      recipient_phone TEXT NOT NULL,
      recipient_address TEXT,
      service_type_id TEXT NOT NULL REFERENCES service_types(id),
      category_id TEXT NOT NULL REFERENCES package_categories(id),
      estimated_weight_kg REAL NOT NULL DEFAULT 1,
      declared_notes TEXT,
      status TEXT NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','CONVERTED','CANCELLED')),
      converted_shipment_id TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS shipments (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL REFERENCES companies(id),
      tracking_number TEXT NOT NULL UNIQUE,
      request_id TEXT REFERENCES shipment_requests(id),
      sender_customer_id TEXT NOT NULL REFERENCES customers(id),
      origin_agency_id TEXT NOT NULL REFERENCES agencies(id),
      destination_agency_id TEXT NOT NULL REFERENCES agencies(id),
      destination_city_id TEXT NOT NULL REFERENCES cities(id),
      service_type_id TEXT NOT NULL REFERENCES service_types(id),
      reception_mode TEXT NOT NULL,
      delivery_mode TEXT NOT NULL,
      pickup_address TEXT,
      recipient_name TEXT NOT NULL,
      recipient_phone TEXT NOT NULL,
      recipient_address TEXT,
      payment_timing TEXT NOT NULL,
      insurance_opted INTEGER NOT NULL DEFAULT 0,
      declared_value_xof REAL NOT NULL DEFAULT 0,
      insurance_rate_percent REAL NOT NULL DEFAULT 0,
      insurance_fee_xof REAL NOT NULL DEFAULT 0,
      base_tariff_xof REAL NOT NULL DEFAULT 0,
      total_amount_xof REAL NOT NULL DEFAULT 0,
      pricing_snapshot_json TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'VALIDATED' CHECK(status IN ('DRAFT','VALIDATED','IN_PROGRESS','COMPLETED','CANCELLED')),
      created_by TEXT REFERENCES users(id),
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS packages (
      id TEXT PRIMARY KEY,
      shipment_id TEXT NOT NULL REFERENCES shipments(id),
      tracking_number TEXT NOT NULL UNIQUE,
      barcode_value TEXT NOT NULL UNIQUE,
      category_id TEXT NOT NULL REFERENCES package_categories(id),
      description TEXT NOT NULL,
      weight_kg REAL NOT NULL,
      length_cm REAL NOT NULL DEFAULT 30,
      width_cm REAL NOT NULL DEFAULT 25,
      height_cm REAL NOT NULL DEFAULT 20,
      is_fragile INTEGER NOT NULL DEFAULT 0,
      logistic_status TEXT NOT NULL CHECK(logistic_status IN (
        'REGISTERED','AWAITING_PICKUP','PICKED_UP','RECEIVED_AT_AGENCY',
        'AWAITING_STORAGE','STORED','PREPARING_DISPATCH','HANDED_TO_PARTNER',
        'IN_TRANSIT','ARRIVED_AT_DESTINATION','OUT_FOR_DELIVERY',
        'DELIVERY_FAILED','DELIVERED','RETURNING','RETURNED','DAMAGED_OR_LOST'
      )),
      current_agency_id TEXT REFERENCES agencies(id),
      current_warehouse_id TEXT REFERENCES warehouses(id),
      current_location_id TEXT REFERENCES storage_locations(id),
      financial_status TEXT NOT NULL CHECK(financial_status IN ('UNPAID','PARTIAL','PAID','POSTPAID_DUE','REFUNDED')),
      delivery_status TEXT NOT NULL CHECK(delivery_status IN ('PENDING','READY_FOR_PICKUP','ASSIGNED','IN_DELIVERY','FAILED_ATTEMPT','DELIVERED')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS package_items (
      id TEXT PRIMARY KEY,
      package_id TEXT NOT NULL REFERENCES packages(id),
      name TEXT NOT NULL,
      quantity INTEGER NOT NULL DEFAULT 1,
      unit_value_xof REAL NOT NULL DEFAULT 0,
      weight_kg REAL NOT NULL DEFAULT 0,
      notes TEXT
    );

    CREATE TABLE IF NOT EXISTS package_events (
      id TEXT PRIMARY KEY,
      package_id TEXT NOT NULL REFERENCES packages(id),
      event_type TEXT NOT NULL,
      previous_status TEXT,
      new_status TEXT NOT NULL,
      agency_id TEXT REFERENCES agencies(id),
      warehouse_id TEXT REFERENCES warehouses(id),
      location_id TEXT REFERENCES storage_locations(id),
      actor_user_id TEXT REFERENCES users(id),
      actor_name TEXT NOT NULL,
      notes TEXT,
      is_public INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS stock_movements (
      id TEXT PRIMARY KEY,
      package_id TEXT NOT NULL REFERENCES packages(id),
      movement_type TEXT NOT NULL CHECK(movement_type IN ('INBOUND_SCAN','PUTAWAY','TRANSFER_INTERNAL','OUTBOUND_DISPATCH','DESTINATION_RECEIPT','PICKUP_RELEASE')),
      from_warehouse_id TEXT REFERENCES warehouses(id),
      from_location_id TEXT REFERENCES storage_locations(id),
      to_warehouse_id TEXT REFERENCES warehouses(id),
      to_location_id TEXT REFERENCES storage_locations(id),
      performed_by TEXT REFERENCES users(id),
      performed_by_name TEXT NOT NULL,
      notes TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pricing_rules (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL REFERENCES companies(id),
      name TEXT NOT NULL,
      origin_city_id TEXT NOT NULL REFERENCES cities(id),
      destination_city_id TEXT NOT NULL REFERENCES cities(id),
      service_type_id TEXT NOT NULL REFERENCES service_types(id),
      category_id TEXT REFERENCES package_categories(id),
      base_price_xof REAL NOT NULL,
      price_per_kg_xof REAL NOT NULL,
      min_weight_kg REAL NOT NULL DEFAULT 0,
      max_weight_kg REAL NOT NULL DEFAULT 200,
      insurance_rate_percent REAL NOT NULL DEFAULT 1.5,
      insurance_min_fee_xof REAL NOT NULL DEFAULT 500,
      insurance_max_coverage_xof REAL NOT NULL DEFAULT 5000000,
      is_active INTEGER NOT NULL DEFAULT 1,
      valid_from TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS invoices (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL REFERENCES companies(id),
      invoice_number TEXT NOT NULL UNIQUE,
      shipment_id TEXT NOT NULL REFERENCES shipments(id),
      customer_id TEXT NOT NULL REFERENCES customers(id),
      subtotal_xof REAL NOT NULL,
      insurance_xof REAL NOT NULL DEFAULT 0,
      total_xof REAL NOT NULL,
      paid_xof REAL NOT NULL DEFAULT 0,
      payment_timing TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('DRAFT','ISSUED','PARTIALLY_PAID','PAID','OVERDUE','CANCELLED')),
      due_date TEXT NOT NULL,
      issued_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS payments (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL REFERENCES companies(id),
      invoice_id TEXT NOT NULL REFERENCES invoices(id),
      customer_id TEXT NOT NULL REFERENCES customers(id),
      payment_reference TEXT NOT NULL UNIQUE,
      method TEXT NOT NULL,
      provider TEXT NOT NULL,
      amount_xof REAL NOT NULL,
      status TEXT NOT NULL DEFAULT 'CONFIRMED' CHECK(status IN ('CONFIRMED','PENDING_VERIFICATION','REFUNDED')),
      confirmed_by TEXT REFERENCES users(id),
      notes TEXT,
      paid_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS partner_manifests (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL REFERENCES companies(id),
      manifest_number TEXT NOT NULL UNIQUE,
      partner_id TEXT NOT NULL REFERENCES partners(id),
      origin_agency_id TEXT NOT NULL REFERENCES agencies(id),
      destination_agency_id TEXT NOT NULL REFERENCES agencies(id),
      status TEXT NOT NULL CHECK(status IN ('DRAFT','DISPATCHED','IN_TRANSIT','RECEIVED','CLOSED')),
      driver_name TEXT,
      vehicle_plate TEXT,
      dispatched_at TEXT,
      received_at TEXT,
      created_by TEXT REFERENCES users(id),
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS manifest_packages (
      manifest_id TEXT NOT NULL REFERENCES partner_manifests(id),
      package_id TEXT NOT NULL REFERENCES packages(id),
      handed_over_at TEXT NOT NULL,
      received_at TEXT,
      condition_notes TEXT,
      PRIMARY KEY (manifest_id, package_id)
    );

    CREATE TABLE IF NOT EXISTS inter_agency_transfers (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL REFERENCES companies(id),
      transfer_number TEXT NOT NULL UNIQUE,
      from_agency_id TEXT NOT NULL REFERENCES agencies(id),
      to_agency_id TEXT NOT NULL REFERENCES agencies(id),
      partner_manifest_id TEXT REFERENCES partner_manifests(id),
      status TEXT NOT NULL CHECK(status IN ('PREPARING','IN_TRANSIT','ARRIVED','VERIFIED')),
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS deliveries (
      id TEXT PRIMARY KEY,
      package_id TEXT NOT NULL REFERENCES packages(id),
      delivery_mode TEXT NOT NULL,
      agency_id TEXT NOT NULL REFERENCES agencies(id),
      courier_name TEXT,
      courier_phone TEXT,
      recipient_name TEXT NOT NULL,
      recipient_phone TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('PENDING','ASSIGNED','IN_PROGRESS','FAILED','DELIVERED')),
      is_active INTEGER NOT NULL DEFAULT 1,
      delivered_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_one_active_delivery_per_package
      ON deliveries(package_id) WHERE is_active = 1;

    CREATE TABLE IF NOT EXISTS delivery_attempts (
      id TEXT PRIMARY KEY,
      delivery_id TEXT NOT NULL REFERENCES deliveries(id),
      attempt_number INTEGER NOT NULL,
      outcome TEXT NOT NULL,
      notes TEXT,
      attempted_at TEXT NOT NULL,
      recorded_by TEXT REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS delivery_otps (
      id TEXT PRIMARY KEY,
      delivery_id TEXT NOT NULL REFERENCES deliveries(id),
      package_id TEXT NOT NULL REFERENCES packages(id),
      otp_hash TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      attempts_count INTEGER NOT NULL DEFAULT 0,
      verified_at TEXT,
      is_used INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL REFERENCES companies(id),
      channel TEXT NOT NULL CHECK(channel IN ('SMS','WHATSAPP','EMAIL')),
      recipient TEXT NOT NULL,
      subject TEXT NOT NULL,
      message_body TEXT NOT NULL,
      package_id TEXT REFERENCES packages(id),
      status TEXT NOT NULL DEFAULT 'SENT',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS claims (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL REFERENCES companies(id),
      claim_number TEXT NOT NULL UNIQUE,
      package_id TEXT NOT NULL REFERENCES packages(id),
      customer_id TEXT REFERENCES customers(id),
      claim_type TEXT NOT NULL,
      description TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'OPEN' CHECK(status IN ('OPEN','INVESTIGATING','RESOLVED','REJECTED')),
      resolution_notes TEXT,
      assigned_to TEXT REFERENCES users(id),
      created_at TEXT NOT NULL,
      resolved_at TEXT
    );

    CREATE TABLE IF NOT EXISTS sequences (
      seq_key TEXT PRIMARY KEY,
      last_value INTEGER NOT NULL DEFAULT 0
    );
  `);

  migrateExistingDatabase();
}

function migrateExistingDatabase(): void {
  // 1. Add session revocation columns to users if missing on existing DB
  const userCols = db.prepare('PRAGMA table_info(users)').all() as { name: string }[];
  const colNames = new Set(userCols.map(c => c.name));
  if (!colNames.has('token_version')) {
    db.exec('ALTER TABLE users ADD COLUMN token_version INTEGER NOT NULL DEFAULT 1');
  }
  if (!colNames.has('force_logout_reason')) {
    db.exec('ALTER TABLE users ADD COLUMN force_logout_reason TEXT');
  }

  // 2. Relax legacy CHECK constraints on lookup-backed columns if DB predates configurable lists
  const tableRebuilds: { table: string; checkNeedle: string; newCreateSql: string; afterSql?: string }[] = [
    {
      table: 'storage_locations',
      checkNeedle: 'CHECK(location_type',
      newCreateSql: `CREATE TABLE storage_locations (
        id TEXT PRIMARY KEY,
        warehouse_id TEXT NOT NULL REFERENCES warehouses(id),
        parent_id TEXT REFERENCES storage_locations(id),
        code TEXT NOT NULL,
        name TEXT NOT NULL,
        location_type TEXT NOT NULL,
        max_capacity INTEGER NOT NULL DEFAULT 50,
        max_weight_kg REAL NOT NULL DEFAULT 500,
        current_count INTEGER NOT NULL DEFAULT 0,
        is_active INTEGER NOT NULL DEFAULT 1,
        notes TEXT,
        UNIQUE(warehouse_id, code)
      )`,
    },
    {
      table: 'partners',
      checkNeedle: 'CHECK(partner_type',
      newCreateSql: `CREATE TABLE partners (
        id TEXT PRIMARY KEY,
        company_id TEXT NOT NULL REFERENCES companies(id),
        code TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        partner_type TEXT NOT NULL,
        contact_name TEXT NOT NULL,
        phone TEXT NOT NULL,
        email TEXT,
        cities_covered TEXT NOT NULL,
        is_active INTEGER NOT NULL DEFAULT 1
      )`,
    },
    {
      table: 'customers',
      checkNeedle: 'CHECK(customer_type',
      newCreateSql: `CREATE TABLE customers (
        id TEXT PRIMARY KEY,
        company_id TEXT NOT NULL REFERENCES companies(id),
        reference TEXT NOT NULL UNIQUE,
        customer_type TEXT NOT NULL,
        full_name TEXT NOT NULL,
        company_name TEXT,
        tax_id TEXT,
        phone TEXT NOT NULL,
        email TEXT,
        city_id TEXT REFERENCES cities(id),
        address TEXT NOT NULL,
        payment_terms TEXT NOT NULL DEFAULT 'PREPAID',
        credit_limit_xof REAL NOT NULL DEFAULT 0,
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL
      )`,
    },
    {
      table: 'shipment_requests',
      checkNeedle: 'CHECK(reception_mode',
      newCreateSql: `CREATE TABLE shipment_requests (
        id TEXT PRIMARY KEY,
        company_id TEXT NOT NULL REFERENCES companies(id),
        request_number TEXT NOT NULL UNIQUE,
        customer_id TEXT REFERENCES customers(id),
        requester_name TEXT NOT NULL,
        requester_phone TEXT NOT NULL,
        origin_agency_id TEXT NOT NULL REFERENCES agencies(id),
        destination_city_id TEXT NOT NULL REFERENCES cities(id),
        reception_mode TEXT NOT NULL,
        delivery_mode TEXT NOT NULL,
        pickup_address TEXT,
        pickup_date TEXT,
        pickup_slot TEXT,
        recipient_name TEXT NOT NULL,
        recipient_phone TEXT NOT NULL,
        recipient_address TEXT,
        service_type_id TEXT NOT NULL REFERENCES service_types(id),
        category_id TEXT NOT NULL REFERENCES package_categories(id),
        estimated_weight_kg REAL NOT NULL DEFAULT 1,
        declared_notes TEXT,
        status TEXT NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','CONVERTED','CANCELLED')),
        converted_shipment_id TEXT,
        created_at TEXT NOT NULL
      )`,
    },
    {
      table: 'shipments',
      checkNeedle: 'CHECK(reception_mode',
      newCreateSql: `CREATE TABLE shipments (
        id TEXT PRIMARY KEY,
        company_id TEXT NOT NULL REFERENCES companies(id),
        tracking_number TEXT NOT NULL UNIQUE,
        request_id TEXT REFERENCES shipment_requests(id),
        sender_customer_id TEXT NOT NULL REFERENCES customers(id),
        origin_agency_id TEXT NOT NULL REFERENCES agencies(id),
        destination_agency_id TEXT NOT NULL REFERENCES agencies(id),
        destination_city_id TEXT NOT NULL REFERENCES cities(id),
        service_type_id TEXT NOT NULL REFERENCES service_types(id),
        reception_mode TEXT NOT NULL,
        delivery_mode TEXT NOT NULL,
        pickup_address TEXT,
        recipient_name TEXT NOT NULL,
        recipient_phone TEXT NOT NULL,
        recipient_address TEXT,
        payment_timing TEXT NOT NULL,
        insurance_opted INTEGER NOT NULL DEFAULT 0,
        declared_value_xof REAL NOT NULL DEFAULT 0,
        insurance_rate_percent REAL NOT NULL DEFAULT 0,
        insurance_fee_xof REAL NOT NULL DEFAULT 0,
        base_tariff_xof REAL NOT NULL DEFAULT 0,
        total_amount_xof REAL NOT NULL DEFAULT 0,
        pricing_snapshot_json TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'VALIDATED' CHECK(status IN ('DRAFT','VALIDATED','IN_PROGRESS','COMPLETED','CANCELLED')),
        created_by TEXT REFERENCES users(id),
        created_at TEXT NOT NULL
      )`,
    },
    {
      table: 'payments',
      checkNeedle: 'CHECK(method',
      newCreateSql: `CREATE TABLE payments (
        id TEXT PRIMARY KEY,
        company_id TEXT NOT NULL REFERENCES companies(id),
        invoice_id TEXT NOT NULL REFERENCES invoices(id),
        customer_id TEXT NOT NULL REFERENCES customers(id),
        payment_reference TEXT NOT NULL UNIQUE,
        method TEXT NOT NULL,
        provider TEXT NOT NULL,
        amount_xof REAL NOT NULL,
        status TEXT NOT NULL DEFAULT 'CONFIRMED' CHECK(status IN ('CONFIRMED','PENDING_VERIFICATION','REFUNDED')),
        confirmed_by TEXT REFERENCES users(id),
        notes TEXT,
        paid_at TEXT NOT NULL
      )`,
    },
    {
      table: 'deliveries',
      checkNeedle: 'CHECK(delivery_mode',
      newCreateSql: `CREATE TABLE deliveries (
        id TEXT PRIMARY KEY,
        package_id TEXT NOT NULL REFERENCES packages(id),
        delivery_mode TEXT NOT NULL,
        agency_id TEXT NOT NULL REFERENCES agencies(id),
        courier_name TEXT,
        courier_phone TEXT,
        recipient_name TEXT NOT NULL,
        recipient_phone TEXT NOT NULL,
        status TEXT NOT NULL CHECK(status IN ('PENDING','ASSIGNED','IN_PROGRESS','FAILED','DELIVERED')),
        is_active INTEGER NOT NULL DEFAULT 1,
        delivered_at TEXT,
        created_at TEXT NOT NULL
      )`,
      afterSql: 'CREATE UNIQUE INDEX IF NOT EXISTS idx_one_active_delivery_per_package ON deliveries(package_id) WHERE is_active = 1;',
    },
    {
      table: 'delivery_attempts',
      checkNeedle: 'CHECK(outcome',
      newCreateSql: `CREATE TABLE delivery_attempts (
        id TEXT PRIMARY KEY,
        delivery_id TEXT NOT NULL REFERENCES deliveries(id),
        attempt_number INTEGER NOT NULL,
        outcome TEXT NOT NULL,
        notes TEXT,
        attempted_at TEXT NOT NULL,
        recorded_by TEXT REFERENCES users(id)
      )`,
    },
    {
      table: 'claims',
      checkNeedle: 'CHECK(claim_type',
      newCreateSql: `CREATE TABLE claims (
        id TEXT PRIMARY KEY,
        company_id TEXT NOT NULL REFERENCES companies(id),
        claim_number TEXT NOT NULL UNIQUE,
        package_id TEXT NOT NULL REFERENCES packages(id),
        customer_id TEXT REFERENCES customers(id),
        claim_type TEXT NOT NULL,
        description TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'OPEN' CHECK(status IN ('OPEN','INVESTIGATING','RESOLVED','REJECTED')),
        resolution_notes TEXT,
        assigned_to TEXT REFERENCES users(id),
        created_at TEXT NOT NULL,
        resolved_at TEXT
      )`,
    },
  ];

  const needsMigration = tableRebuilds.some(item => {
    const row = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?").get(item.table) as { sql?: string } | undefined;
    return row?.sql && row.sql.includes(item.checkNeedle);
  });

  if (needsMigration) {
    db.pragma('foreign_keys = OFF');
    const migrateTx = db.transaction(() => {
      for (const item of tableRebuilds) {
        const row = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?").get(item.table) as { sql?: string } | undefined;
        if (!row?.sql || !row.sql.includes(item.checkNeedle)) continue;
        const tmpName = `${item.table}_tmp_mig`;
        const tmpCreate = item.newCreateSql.replace(`CREATE TABLE ${item.table}`, `CREATE TABLE ${tmpName}`);
        db.exec(tmpCreate);
        db.exec(`INSERT INTO ${tmpName} SELECT * FROM ${item.table}`);
        db.exec(`DROP TABLE ${item.table}`);
        db.exec(`ALTER TABLE ${tmpName} RENAME TO ${item.table}`);
        if (item.afterSql) {
          db.exec(item.afterSql);
        }
      }
    });
    migrateTx();
    db.pragma('foreign_keys = ON');
  }
}

export function ensureConfigurableDefaults(): void {
  const companyRow = db.prepare('SELECT id FROM companies LIMIT 1').get() as { id: string } | undefined;
  if (!companyRow) return;
  const companyId = companyRow.id;
  const t = nowIso();

  const tx = db.transaction(() => {
    // 1. Seed app_menus
    const menus: [string, string, string, number][] = [
      ['dashboard', 'Tableau de bord', 'Indicateurs, graphiques et vue globale', 1],
      ['shipments', 'Expéditions & Demandes', 'Création multi-colis et conversion des demandes', 2],
      ['packages', 'Colis & Suivi individuel', 'Inspection QR, dimensions et transitions', 3],
      ['warehouse', 'Entrepôts & Emplacements', 'Arborescence physique et mouvements de stock', 4],
      ['transport', 'Transport & Partenaires', 'Bordereaux transporteurs et transferts inter-agences', 5],
      ['deliveries', 'Livraisons & Preuve OTP', 'Affectation livreurs, SMS et validation OTP', 6],
      ['finance', 'Tarifs & Finances', 'Facturation, encaissements et grilles tarifaires', 7],
      ['settings', 'Paramétrage & Administration', 'Clients, litiges, listes, menus, fonctions et utilisateurs', 8],
    ];
    for (const [key, label, desc, order] of menus) {
      db.prepare(`
        INSERT INTO app_menus (menu_key, label, description, sort_order, is_active)
        VALUES (?, ?, ?, ?, 1)
        ON CONFLICT(menu_key) DO UPDATE SET label = excluded.label, description = excluded.description, sort_order = excluded.sort_order
      `).run(key, label, desc, order);
    }

    // 2. Seed default role_menus only if role has 0 menu mappings yet
    const defaultRoleMenus: Record<string, string[]> = {
      'role-admin': ['dashboard', 'shipments', 'packages', 'warehouse', 'transport', 'deliveries', 'finance', 'settings'],
      'role-agency-mgr': ['dashboard', 'shipments', 'packages', 'warehouse', 'transport', 'deliveries', 'finance', 'settings'],
      'role-warehouse': ['dashboard', 'packages', 'warehouse', 'transport'],
      'role-partner': ['dashboard', 'packages', 'transport'],
      'role-customer': ['dashboard', 'shipments', 'packages', 'finance', 'settings'],
    };
    for (const [roleId, mKeys] of Object.entries(defaultRoleMenus)) {
      const roleExists = db.prepare('SELECT id FROM roles WHERE id = ?').get(roleId);
      if (!roleExists) continue;
      const existingCount = (db.prepare('SELECT COUNT(*) AS c FROM role_menus WHERE role_id = ?').get(roleId) as { c: number }).c;
      if (existingCount === 0) {
        for (const mk of mKeys) {
          db.prepare('INSERT OR IGNORE INTO role_menus (role_id, menu_key) VALUES (?, ?)').run(roleId, mk);
        }
      }
    }

    // 3. Seed configurable lookup_options for all dropdown lists
    const defaultLookups: [string, string, string, string | null, number][] = [
      // reception_mode
      ['reception_mode', 'AGENCY_DROP', 'Dépôt physique en agence', 'Le client dépose le colis au guichet', 10],
      ['reception_mode', 'HOME_PICKUP', 'Enlèvement à domicile', 'Collecte programmée à l\'adresse de l\'expéditeur', 20],
      // delivery_mode
      ['delivery_mode', 'HOME_DELIVERY', 'Livraison à domicile (OTP)', 'Remise au destinataire contre code OTP', 10],
      ['delivery_mode', 'AGENCY_PICKUP', 'Retrait en agence (OTP)', 'Retrait au comptoir d\'arrivée contre code OTP', 20],
      // payment_timing
      ['payment_timing', 'BEFORE_SHIPMENT', 'Avant expédition', 'Règlement exigé au dépôt', 10],
      ['payment_timing', 'AFTER_DELIVERY', 'Après livraison (contrat)', 'Facturation post-paiement selon contrat client', 20],
      // payment_method
      ['payment_method', 'CASH', 'Espèces en agence', 'Encaissement caisse guichet', 10],
      ['payment_method', 'MOBILE_MONEY_AGENCY', 'Mobile Money en agence', 'Encaissement mobile au comptoir', 20],
      ['payment_method', 'MOBILE_MONEY_ONLINE', 'Mobile Money en ligne', 'Paiement à distance validé', 30],
      ['payment_method', 'CARD', 'Carte bancaire', 'TPE / Carte Visa ou Mastercard', 40],
      ['payment_method', 'BANK_TRANSFER', 'Virement bancaire', 'Règlement par virement compte entreprise', 50],
      // payment_provider
      ['payment_provider', 'WAVE', 'Wave', 'Portefeuille mobile Wave CI', 10],
      ['payment_provider', 'ORANGE_MONEY', 'Orange Money', 'Orange Money Côte d\'Ivoire', 20],
      ['payment_provider', 'MTN_MOMO', 'MTN MoMo', 'MTN Mobile Money CI', 30],
      ['payment_provider', 'MOOV', 'Moov Money', 'Moov Africa Money', 40],
      ['payment_provider', 'CASH', 'Caisse Agence', 'Caisse physique de l\'agence', 50],
      ['payment_provider', 'BANK', 'Banque', 'Établissement bancaire partenaire', 60],
      // pickup_slot
      ['pickup_slot', '09h00 - 12h00', 'Matin (09h00 - 12h00)', 'Passage coursier matinée', 10],
      ['pickup_slot', '14h00 - 17h00', 'Après-midi (14h00 - 17h00)', 'Passage coursier après-midi', 20],
      // customer_type
      ['customer_type', 'INDIVIDUAL', 'Particulier', 'Client personne physique', 10],
      ['customer_type', 'BUSINESS', 'Professionnel / Entreprise', 'Compte société avec RCCM / NCC', 20],
      // payment_terms
      ['payment_terms', 'PREPAID', 'Avant expédition (Prépayé)', 'Paiement comptant requis', 10],
      ['payment_terms', 'POSTPAID', 'Après livraison (Contrat)', 'Facturation périodique avec plafond crédit', 20],
      // claim_type
      ['claim_type', 'DELAY', 'Retard d\'acheminement', 'Délai dépassé par rapport au service choisi', 10],
      ['claim_type', 'DAMAGE', 'Colis endommagé', 'Avérie ou casse constatée', 20],
      ['claim_type', 'LOSS', 'Perte / Égarement', 'Colis non localisé', 30],
      ['claim_type', 'BILLING', 'Facturation', 'Écart de tarif ou facture', 40],
      ['claim_type', 'OTHER', 'Autre motif', 'Autre demande client', 50],
      // delivery_failure_outcome
      ['delivery_failure_outcome', 'ABSENT', 'Destinataire absent', 'Personne présente à l\'adresse indiquée', 10],
      ['delivery_failure_outcome', 'WRONG_ADDRESS', 'Adresse incorrecte', 'Localisation introuvable ou incomplète', 20],
      ['delivery_failure_outcome', 'REFUSED', 'Colis refusé', 'Destinataire refuse la réception', 30],
      ['delivery_failure_outcome', 'UNREACHABLE', 'Téléphone injoignable', 'Appels et SMS sans réponse', 40],
      // location_type
      ['location_type', 'ZONE', 'Zone', 'Grande zone d\'entrepôt', 10],
      ['location_type', 'RACK', 'Rayon', 'Rayonnage ou allée', 20],
      ['location_type', 'SHELF', 'Étagère', 'Étagère de rangement', 30],
      ['location_type', 'LEVEL', 'Niveau', 'Niveau en hauteur', 40],
      ['location_type', 'BIN', 'Emplacement', 'Casier ou emplacement final', 50],
      ['location_type', 'TRANSIT', 'Zone de transit', 'Quai temporaire départ/arrivée', 60],
      // partner_type
      ['partner_type', 'CARRIER', 'Transporteur inter-urbain', 'Compagnie de car ou fret routier externe', 10],
      ['partner_type', 'LAST_MILE', 'Livreur dernier kilomètre', 'Sous-traitant livraison urbaine', 20],
      ['partner_type', 'INTERNAL_FLEET', 'Flotte interne', 'Véhicules et livreurs propres IvoireFret', 30],
      // account_type
      ['account_type', 'INTERNAL', 'Personnel interne', 'Agent ou responsable en agence', 10],
      ['account_type', 'PARTNER', 'Partenaire transporteur', 'Accès restreint aux bordereaux confiés', 20],
      ['account_type', 'CUSTOMER', 'Client portail', 'Accès client à ses expéditions et factures', 30],
    ];

    for (const [listKey, code, label, desc, order] of defaultLookups) {
      db.prepare(`
        INSERT OR IGNORE INTO lookup_options (id, company_id, list_key, code, label, description, sort_order, is_active, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)
      `).run(`lkp-${listKey}-${code}`.toLowerCase().replace(/[^a-z0-9_-]/g, '_'), companyId, listKey, code, label, desc, order, t);
    }
  });

  tx();
}

export function bootstrapEnvAdminIfEmpty(): void {
  const userCount = (db.prepare('SELECT COUNT(*) AS c FROM users').get() as { c: number }).c;
  if (userCount > 0) return;

  const email = process.env.ADMIN_EMAIL?.trim();
  const password = process.env.ADMIN_PASSWORD?.trim();
  if (!email || !password || password.length < 8) return;

  const firstName = process.env.ADMIN_FIRST_NAME?.trim() || 'Administrateur';
  const lastName = process.env.ADMIN_LAST_NAME?.trim() || 'Principal';
  const phone = process.env.ADMIN_PHONE?.trim() || '+225 27 20 31 45 00';
  const companyRow = db.prepare('SELECT id FROM companies LIMIT 1').get() as { id: string } | undefined;
  const roleRow = db.prepare("SELECT id FROM roles WHERE code = 'ADMIN' LIMIT 1").get() as { id: string } | undefined;
  if (!companyRow || !roleRow) return;

  const t = nowIso();
  const adminId = uuid();
  const passHash = hashPassword(password);
  const agencies = db.prepare('SELECT id, is_hub FROM agencies WHERE is_active = 1 ORDER BY is_hub DESC, name ASC').all() as {
    id: string;
    is_hub: number;
  }[];

  const tx = db.transaction(() => {
    db.prepare(`
      INSERT INTO users (id, company_id, email, phone, password_hash, first_name, last_name, account_type, partner_id, customer_id, is_active, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'INTERNAL', NULL, NULL, 1, ?)
    `).run(adminId, companyRow.id, email, phone, passHash, firstName, lastName, t);

    db.prepare('INSERT INTO user_roles (user_id, role_id, assigned_at) VALUES (?, ?, ?)').run(adminId, roleRow.id, t);

    agencies.forEach((ag, index) => {
      db.prepare('INSERT INTO user_agencies (user_id, agency_id, is_default, assigned_at) VALUES (?, ?, ?, ?)').run(
        adminId,
        ag.id,
        index === 0 ? 1 : 0,
        t
      );
    });
  });

  tx();
}

export function seedDatabaseIfEmpty(): void {
  const existing = db.prepare('SELECT COUNT(*) AS cnt FROM companies').get() as { cnt: number };
  if (existing.cnt > 0) {
    ensureConfigurableDefaults();
    bootstrapEnvAdminIfEmpty();
    return;
  }

  const t = nowIso();
  const companyId = 'comp-ivoirefret-01';
  const countryId = 'ctry-ci';

  const insertBaseline = db.transaction(() => {
    db.prepare(`INSERT INTO companies (id, name, legal_name, registration_number, currency, timezone, phone, email, address, is_active, created_at)
      VALUES (?, ?, ?, ?, 'XOF', 'Africa/Abidjan', ?, ?, ?, 1, ?)`).run(
      companyId, 'IvoireFret', 'IvoireFret Logistique & Transit SARL', 'CI-ABJ-2026-B-18420',
      '+225 27 20 31 45 00', 'contact@ivoirefret.ci', 'Boulevard de Marseille, Zone 4, Abidjan', t
    );

    db.prepare(`INSERT INTO countries (id, company_id, code, name, phone_code, is_active) VALUES (?, ?, 'CI', 'Côte d''Ivoire', '+225', 1)`)
      .run(countryId, companyId);

    const cities = [
      ['city-abj', 'ABJ', 'Abidjan'],
      ['city-sp', 'SPD', 'San-Pédro'],
      ['city-bke', 'BKE', 'Bouaké'],
      ['city-ysk', 'YSK', 'Yamoussoukro'],
      ['city-khg', 'KHG', 'Korhogo'],
    ];
    for (const [id, code, name] of cities) {
      db.prepare('INSERT INTO cities (id, country_id, code, name, is_active) VALUES (?, ?, ?, ?, 1)').run(id, countryId, code, name);
    }

    const zones = [
      ['zone-abj-z4', 'city-abj', 'ABJ-Z4', 'Marcory Zone 4'],
      ['zone-abj-adj', 'city-abj', 'ABJ-ADJ', 'Adjamé Gare Routière'],
      ['zone-sp-ctr', 'city-sp', 'SPD-CTR', 'San-Pédro Centre / Port'],
      ['zone-bke-ctr', 'city-bke', 'BKE-CTR', 'Bouaké Commerce'],
      ['zone-ysk-ctr', 'city-ysk', 'YSK-CTR', 'Yamoussoukro Habitat'],
    ];
    for (const [id, cityId, code, name] of zones) {
      db.prepare('INSERT INTO zones (id, city_id, code, name, is_active) VALUES (?, ?, ?, ?, 1)').run(id, cityId, code, name);
    }

    const agencies = [
      ['ag-abj-hub', 'city-abj', 'zone-abj-z4', 'ABJ', 'Agence Hub Abidjan Zone 4', 'Rue du Canal, Marcory Zone 4, Abidjan', '+225 27 21 35 10 10', 'abidjan@ivoirefret.ci', 1],
      ['ag-sp', 'city-sp', 'zone-sp-ctr', 'SP', 'Agence San-Pédro Port', 'Avenue du Port, Quartier Cité, San-Pédro', '+225 27 34 71 22 05', 'sanpedro@ivoirefret.ci', 0],
      ['ag-bke', 'city-bke', 'zone-bke-ctr', 'BKE', 'Agence Bouaké Centre', 'Boulevard de la Gare, Bouaké', '+225 27 31 63 14 80', 'bouake@ivoirefret.ci', 0],
      ['ag-ysk', 'city-ysk', 'zone-ysk-ctr', 'YSK', 'Agence Yamoussoukro', 'Quartier Millionnaire, Yamoussoukro', '+225 27 30 64 09 12', 'yamoussoukro@ivoirefret.ci', 0],
    ] as const;

    for (const [id, cityId, zoneId, code, name, address, phone, email, isHub] of agencies) {
      db.prepare(`INSERT INTO agencies (id, company_id, city_id, zone_id, code, name, address, phone, email, is_hub, is_active)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`).run(id, companyId, cityId, zoneId, code, name, address, phone, email, isHub);
    }

    const warehouses = [
      ['wh-abj-main', 'ag-abj-hub', 'WH-ABJ-01', 'Entrepôt Principal Abidjan Zone 4', 'Plateforme centrale de tri et distribution'],
      ['wh-sp-main', 'ag-sp', 'WH-SP-01', 'Entrepôt Agence San-Pédro', 'Entrepôt régional expéditions et retraits'],
      ['wh-bke-main', 'ag-bke', 'WH-BKE-01', 'Entrepôt Agence Bouaké', 'Dépôt Nord-Centre'],
    ];
    for (const [id, agId, code, name, desc] of warehouses) {
      db.prepare('INSERT INTO warehouses (id, agency_id, code, name, description, is_active) VALUES (?, ?, ?, ?, ?, 1)')
        .run(id, agId, code, name, desc);
    }

    // Hierarchical Storage Locations (initialized empty with 0 occupancy)
    const locs = [
      ['loc-sp-tr', 'wh-sp-main', null, 'SP-TRANSIT', 'Zone de Transit Départ/Arrivée', 'TRANSIT', 120, 2500],
      ['loc-sp-za', 'wh-sp-main', null, 'SP-ZA', 'Zone A — Colis Standard', 'ZONE', 200, 5000],
      ['loc-sp-za-r1', 'wh-sp-main', 'loc-sp-za', 'SP-ZA-R01', 'Rayon 01', 'RACK', 80, 1500],
      ['loc-sp-za-r1-e2', 'wh-sp-main', 'loc-sp-za-r1', 'SP-ZA-R01-E02', 'Étagère 02', 'SHELF', 40, 600],
      ['loc-sp-za-r1-e2-n3', 'wh-sp-main', 'loc-sp-za-r1-e2', 'SP-ZA-R01-E02-N03', 'Niveau 03', 'LEVEL', 20, 300],
      ['loc-sp-za-r1-e2-n3-b5', 'wh-sp-main', 'loc-sp-za-r1-e2-n3', 'SP-ZA-R01-E02-N03-05', 'Emplacement 05', 'BIN', 12, 150],
      ['loc-sp-za-r1-e2-n3-b6', 'wh-sp-main', 'loc-sp-za-r1-e2-n3', 'SP-ZA-R01-E02-N03-06', 'Emplacement 06 (Fragiles)', 'BIN', 10, 100],
      ['loc-sp-zb', 'wh-sp-main', null, 'SP-ZB', 'Zone B — Volumineux & Palettes', 'ZONE', 60, 4000],
      ['loc-abj-tr', 'wh-abj-main', null, 'ABJ-TRANSIT', 'Quai de Réception & Transit Abidjan', 'TRANSIT', 250, 6000],
      ['loc-abj-za', 'wh-abj-main', null, 'ABJ-ZA', 'Zone A — Tri Express & Retraits', 'ZONE', 300, 6000],
      ['loc-abj-za-r1', 'wh-abj-main', 'loc-abj-za', 'ABJ-ZA-R01', 'Rayon 01 (Électronique & Docs)', 'RACK', 100, 1200],
      ['loc-abj-za-r1-b1', 'wh-abj-main', 'loc-abj-za-r1', 'ABJ-ZA-R01-E01-N01-01', 'Emplacement A-01-01', 'BIN', 25, 250],
      ['loc-abj-za-r1-b2', 'wh-abj-main', 'loc-abj-za-r1', 'ABJ-ZA-R01-E01-N01-02', 'Emplacement A-01-02', 'BIN', 25, 250],
      ['loc-abj-zb', 'wh-abj-main', null, 'ABJ-ZB', 'Zone B — Retraits Agence Prêts', 'ZONE', 120, 2000],
      ['loc-bke-tr', 'wh-bke-main', null, 'BKE-TRANSIT', 'Zone de Transit Bouaké', 'TRANSIT', 80, 1500],
      ['loc-bke-za-b1', 'wh-bke-main', null, 'BKE-ZA-01', 'Rayon Principal BKE-01', 'BIN', 40, 800],
    ] as const;

    for (const [id, whId, parentId, code, name, locType, maxCap, maxW] of locs) {
      db.prepare(`INSERT INTO storage_locations (id, warehouse_id, parent_id, code, name, location_type, max_capacity, max_weight_kg, current_count, is_active)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 1)`).run(id, whId, parentId, code, name, locType, maxCap, maxW);
    }

    // Service Types
    const services = [
      ['srv-std', 'STD', 'Livraison Standard', 'Acheminement inter-urbain sous 24h à 48h', 36],
      ['srv-exp', 'EXP', 'Livraison Express', 'Traitement prioritaire et départ premier convoi (12h-24h)', 18],
      ['srv-eco', 'ECO', 'Fret Économique', 'Tarif optimisé pour colis groupés ou volumineux (48h-72h)', 60],
    ];
    for (const [id, code, name, desc, hrs] of services) {
      db.prepare('INSERT INTO service_types (id, company_id, code, name, description, estimated_hours, is_active) VALUES (?, ?, ?, ?, ?, ?, 1)')
        .run(id, companyId, code, name, desc, hrs);
    }

    // Configurable Package Categories
    const categories = [
      ['cat-doc', 'DOC', 'Documents & Plis', 'Enveloppes scellées, contrats, pièces administratives', 0, 5],
      ['cat-petit', 'SMALL', 'Petit Colis Standard', "Colis compacts jusqu'à 15 kg", 0, 15],
      ['cat-elec', 'ELEC', 'Électronique & High-Tech', 'Téléphones, ordinateurs, équipements sensibles', 1, 30],
      ['cat-fragile', 'FRAG', 'Marchandise Fragile', 'Verre, céramique, flacons et articles délicats', 1, 40],
      ['cat-volum', 'BULK', 'Colis Volumineux', 'Cartons grand format, pièces détachées, équipements', 0, 150],
    ];
    for (const [id, code, name, desc, fragile, maxW] of categories) {
      db.prepare(`INSERT INTO package_categories (id, company_id, code, name, description, requires_fragile_handling, max_weight_kg, is_active)
        VALUES (?, ?, ?, ?, ?, ?, ?, 1)`).run(id, companyId, code, name, desc, fragile, maxW);
    }

    // Pricing Rules
    const pricingRules = [
      ['pr-sp-abj-std', 'San-Pédro → Abidjan (Standard)', 'city-sp', 'city-abj', 'srv-std', null, 3500, 450, 0, 150, 1.5, 500, 5000000],
      ['pr-sp-abj-exp', 'San-Pédro → Abidjan (Express)', 'city-sp', 'city-abj', 'srv-exp', null, 5500, 650, 0, 100, 1.5, 750, 5000000],
      ['pr-abj-sp-std', 'Abidjan → San-Pédro (Standard)', 'city-abj', 'city-sp', 'srv-std', null, 3500, 450, 0, 150, 1.5, 500, 5000000],
      ['pr-abj-bke-std', 'Abidjan → Bouaké (Standard)', 'city-abj', 'city-bke', 'srv-std', null, 3000, 400, 0, 150, 1.5, 500, 5000000],
      ['pr-abj-bke-exp', 'Abidjan → Bouaké (Express)', 'city-abj', 'city-bke', 'srv-exp', null, 5000, 600, 0, 100, 1.5, 750, 5000000],
      ['pr-abj-ysk-std', 'Abidjan → Yamoussoukro (Standard)', 'city-abj', 'city-ysk', 'srv-std', null, 2500, 350, 0, 150, 1.5, 500, 5000000],
      ['pr-sp-bke-std', 'San-Pédro → Bouaké (Standard)', 'city-sp', 'city-bke', 'srv-std', null, 4500, 550, 0, 150, 1.5, 500, 5000000],
      ['pr-abj-khg-eco', 'Abidjan → Korhogo (Économique)', 'city-abj', 'city-khg', 'srv-eco', null, 4000, 450, 0, 200, 1.5, 500, 5000000],
    ];
    for (const [id, name, orig, dest, srv, cat, base, perKg, minW, maxW, insRate, insMin, insMax] of pricingRules) {
      db.prepare(`INSERT INTO pricing_rules (id, company_id, name, origin_city_id, destination_city_id, service_type_id, category_id, base_price_xof, price_per_kg_xof, min_weight_kg, max_weight_kg, insurance_rate_percent, insurance_min_fee_xof, insurance_max_coverage_xof, is_active, valid_from)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`).run(
        id, companyId, name, orig, dest, srv, cat, base, perKg, minW, maxW, insRate, insMin, insMax, t
      );
    }

    // Roles & Permissions
    const perms = [
      ['perm-ship-create', 'shipment.create', 'Créer une expédition', 'Expéditions'],
      ['perm-ship-val', 'shipment.validate', 'Valider une expédition', 'Expéditions'],
      ['perm-pkg-scan', 'package.scan', 'Scanner & faire évoluer un colis', 'Colis'],
      ['perm-pkg-store', 'package.store', 'Ranger et déplacer en entrepôt', 'Entrepôt'],
      ['perm-pay-collect', 'payment.collect', 'Encaisser un paiement', 'Finances'],
      ['perm-part-man', 'partner.manifest', 'Gérer les bordereaux partenaires', 'Transport'],
      ['perm-deliv-otp', 'delivery.otp', 'Gérer les livraisons et valider OTP', 'Livraison'],
      ['perm-adm-all', 'admin.manage', 'Administrer la plateforme et les tarifs', 'Administration'],
    ];
    for (const [id, code, name, mod] of perms) {
      db.prepare('INSERT INTO permissions (id, code, name, module) VALUES (?, ?, ?, ?)').run(id, code, name, mod);
    }

    const roles = [
      ['role-admin', 'ADMIN', 'Administrateur Général', 'Accès complet multi-agences et paramétrage global'],
      ['role-agency-mgr', 'AGENCY_MANAGER', "Responsable d'Agence", 'Gestion complète de son agence, expéditions, stock et finances'],
      ['role-warehouse', 'WAREHOUSE_AGENT', 'Magasinier', "Réception, contrôle, rangement et mouvements d'emplacements"],
      ['role-partner', 'PARTNER_AGENT', 'Agent Partenaire Transporteur', 'Prise en charge et suivi des bordereaux confiés uniquement'],
      ['role-customer', 'CUSTOMER', 'Client', 'Consultation de ses expéditions, colis, factures et OTP'],
    ];
    for (const [id, code, name, desc] of roles) {
      db.prepare('INSERT INTO roles (id, company_id, code, name, description, is_system, is_active) VALUES (?, ?, ?, ?, ?, 1, 1)')
        .run(id, companyId, code, name, desc);
    }

    const rolePermMap: Record<string, string[]> = {
      'role-admin': perms.map(p => p[0]),
      'role-agency-mgr': ['perm-ship-create', 'perm-ship-val', 'perm-pkg-scan', 'perm-pkg-store', 'perm-pay-collect', 'perm-part-man', 'perm-deliv-otp'],
      'role-warehouse': ['perm-pkg-scan', 'perm-pkg-store', 'perm-part-man'],
      'role-partner': ['perm-part-man', 'perm-pkg-scan'],
      'role-customer': [],
    };
    for (const [roleId, pIds] of Object.entries(rolePermMap)) {
      for (const pId of pIds) {
        db.prepare('INSERT INTO role_permissions (role_id, permission_id) VALUES (?, ?)').run(roleId, pId);
      }
    }

    // Company Settings
    db.prepare(`INSERT INTO company_settings (id, company_id, setting_key, setting_value_json, description, updated_at, updated_by)
      VALUES (?, ?, 'otp_validity_minutes', '120', 'Durée de validité des codes OTP en minutes', ?, NULL)`).run(uuid(), companyId, t);
    db.prepare(`INSERT INTO company_settings (id, company_id, setting_key, setting_value_json, description, updated_at, updated_by)
      VALUES (?, ?, 'cod_enabled_v1', 'false', 'Paiement à la livraison désactivé en V1', ?, NULL)`).run(uuid(), companyId, t);
  });

  insertBaseline();
  ensureConfigurableDefaults();
  bootstrapEnvAdminIfEmpty();
}

export function purgeTestDataToProduction(): void {
  const purgeTx = db.transaction(() => {
    db.prepare('DELETE FROM audit_logs').run();
    db.prepare('DELETE FROM notifications').run();
    db.prepare('DELETE FROM delivery_otps').run();
    db.prepare('DELETE FROM delivery_attempts').run();
    db.prepare('DELETE FROM deliveries').run();
    db.prepare('DELETE FROM inter_agency_transfers').run();
    db.prepare('DELETE FROM manifest_packages').run();
    db.prepare('DELETE FROM partner_manifests').run();
    db.prepare('DELETE FROM payments').run();
    db.prepare('DELETE FROM invoices').run();
    db.prepare('DELETE FROM stock_movements').run();
    db.prepare('DELETE FROM package_events').run();
    db.prepare('DELETE FROM package_items').run();
    db.prepare('DELETE FROM claims').run();
    db.prepare('DELETE FROM packages').run();
    db.prepare('DELETE FROM shipments').run();
    db.prepare('DELETE FROM shipment_requests').run();
    db.prepare('DELETE FROM sequences').run();
    db.prepare('DELETE FROM user_menu_overrides').run();
    db.prepare('DELETE FROM user_agencies').run();
    db.prepare('DELETE FROM user_roles').run();
    db.prepare('DELETE FROM users').run();
    db.prepare('DELETE FROM customers').run();
    db.prepare('DELETE FROM partners').run();
    db.prepare('UPDATE storage_locations SET current_count = 0').run();
    db.prepare('UPDATE company_settings SET updated_by = NULL').run();
  });

  purgeTx();
  ensureConfigurableDefaults();
  bootstrapEnvAdminIfEmpty();
  db.exec('VACUUM');
}
