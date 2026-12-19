import { Router } from 'express';
import QRCode from 'qrcode';
import {
  attachAuth,
  clearSessionCookie,
  computeUserEffectiveMenus,
  isAdmin,
  loadAuthUser,
  requireAuth,
  requirePermission,
  setSessionCookie,
  writeAuditLog,
  type AuthedRequest,
} from './auth.ts';
import { db, hashPassword, nowIso, uuid, verifyPassword } from './db.ts';
import {
  ALLOWED_TRANSITIONS,
  calculateQuote,
  canTransition,
  generateOtpCode,
  getLocationPath,
  hashOtp,
  LOGISTIC_STATUS_LABELS,
  nextSequence,
} from './transitions.ts';

export const apiRouter = Router();
apiRouter.use(attachAuth);

const COMPANY_ID = 'comp-ivoirefret-01';

apiRouter.get('/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: nowIso() });
});

// ============================================================
// AUTHENTICATION, INITIAL SETUP & SESSION
// ============================================================
apiRouter.get('/auth/setup-status', (_req, res) => {
  const userCount = (db.prepare('SELECT COUNT(*) AS c FROM users').get() as { c: number }).c;
  res.json({ needsSetup: userCount === 0 });
});

apiRouter.post('/auth/setup-admin', (req, res) => {
  const { email, password, firstName, lastName, phone } = req.body || {};
  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanFirst = String(firstName || '').trim();
  const cleanLast = String(lastName || '').trim();
  const cleanPhone = String(phone || '').trim();
  const rawPass = String(password || '');

  if (!cleanEmail || !cleanEmail.includes('@') || !cleanFirst || !cleanLast || !cleanPhone) {
    res.status(400).json({ error: 'Tous les champs (prénom, nom, téléphone, e-mail) sont obligatoires.' });
    return;
  }
  if (rawPass.length < 8) {
    res.status(400).json({ error: 'Le mot de passe administrateur doit contenir au moins 8 caractères.' });
    return;
  }

  const adminRole = db.prepare("SELECT id FROM roles WHERE code = 'ADMIN' LIMIT 1").get() as { id: string } | undefined;
  if (!adminRole) {
    res.status(500).json({ error: 'Rôle ADMIN introuvable dans la configuration.' });
    return;
  }

  const adminId = uuid();
  const t = nowIso();
  const passHash = hashPassword(rawPass);
  const agencies = db.prepare('SELECT id, is_hub FROM agencies WHERE is_active = 1 ORDER BY is_hub DESC, name ASC').all() as {
    id: string;
    is_hub: number;
  }[];

  try {
    const setupTx = db.transaction(() => {
      const userCount = (db.prepare('SELECT COUNT(*) AS c FROM users').get() as { c: number }).c;
      if (userCount > 0) {
        throw new Error('ALREADY_INITIALIZED');
      }
      db.prepare(`
        INSERT INTO users (id, company_id, email, phone, password_hash, first_name, last_name, account_type, partner_id, customer_id, is_active, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'INTERNAL', NULL, NULL, 1, ?)
      `).run(adminId, COMPANY_ID, cleanEmail, cleanPhone, passHash, cleanFirst, cleanLast, t);

      db.prepare('INSERT INTO user_roles (user_id, role_id, assigned_at) VALUES (?, ?, ?)').run(adminId, adminRole.id, t);
      agencies.forEach((ag, index) => {
        db.prepare('INSERT INTO user_agencies (user_id, agency_id, is_default, assigned_at) VALUES (?, ?, ?, ?)').run(
          adminId,
          ag.id,
          index === 0 ? 1 : 0,
          t
        );
      });
    });

    setupTx();
  } catch (err: any) {
    if (err?.message === 'ALREADY_INITIALIZED') {
      res.status(403).json({ error: 'Un compte administrateur est déjà configuré. Utilisez la connexion standard.' });
      return;
    }
    throw err;
  }

  const token = setSessionCookie(res, adminId, 1, req);
  const authUser = loadAuthUser(adminId);
  writeAuditLog({
    companyId: COMPANY_ID,
    user: authUser,
    action: 'INITIAL_ADMIN_CREATED',
    entityType: 'USER',
    entityId: adminId,
    newValues: { email: cleanEmail },
    ipAddress: req.ip,
  });

  res.status(201).json({ user: authUser, token });
});

apiRouter.post('/auth/login', (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) {
    res.status(400).json({ error: 'E-mail et mot de passe requis.' });
    return;
  }

  const userRow = db.prepare('SELECT * FROM users WHERE LOWER(email) = LOWER(?)').get(String(email).trim()) as Record<string, any> | undefined;
  if (!userRow || !userRow.is_active || !verifyPassword(String(password), userRow.password_hash)) {
    res.status(401).json({ error: 'Identifiants invalides ou compte désactivé.' });
    return;
  }

  db.prepare('UPDATE users SET last_login_at = ?, force_logout_reason = NULL WHERE id = ?').run(nowIso(), userRow.id);
  const token = setSessionCookie(res, userRow.id, userRow.token_version ?? 1, req);

  const authUser = loadAuthUser(userRow.id);
  writeAuditLog({
    companyId: COMPANY_ID,
    user: authUser,
    action: 'USER_LOGIN',
    entityType: 'USER',
    entityId: userRow.id,
    ipAddress: req.ip,
  });

  res.json({ user: authUser, token });
});

apiRouter.post('/auth/logout', (req: AuthedRequest, res) => {
  if (req.user) {
    writeAuditLog({
      companyId: COMPANY_ID,
      user: req.user,
      action: 'USER_LOGOUT',
      entityType: 'USER',
      entityId: req.user.id,
      ipAddress: req.ip,
    });
  }
  clearSessionCookie(res, req);
  res.json({ ok: true });
});

apiRouter.get('/auth/me', (req: AuthedRequest, res) => {
  if (req.authRevokedReason) {
    res.status(401).json({ user: null, error: req.authRevokedReason, revoked: true });
    return;
  }
  res.json({ user: req.user || null });
});

// ============================================================
// PUBLIC ENDPOINTS (Tracking, Catalog, Quote, Online Request)
// ============================================================
apiRouter.get('/public/catalog', (_req, res) => {
  const cities = db.prepare('SELECT id, code, name FROM cities WHERE is_active = 1 ORDER BY name').all();
  const agencies = db.prepare(`
    SELECT a.id, a.code, a.name, a.address, a.phone, a.city_id, c.name AS city_name, a.is_hub
    FROM agencies a JOIN cities c ON c.id = a.city_id
    WHERE a.is_active = 1 ORDER BY a.is_hub DESC, a.name
  `).all();
  const serviceTypes = db.prepare('SELECT id, code, name, description, estimated_hours FROM service_types WHERE is_active = 1 ORDER BY estimated_hours ASC, name ASC').all();
  const categories = db.prepare('SELECT id, code, name, description, requires_fragile_handling, max_weight_kg FROM package_categories WHERE is_active = 1 ORDER BY name').all();

  const lookupRows = db.prepare(`
    SELECT id, list_key, code, label, description, sort_order, is_active
    FROM lookup_options
    WHERE is_active = 1
    ORDER BY list_key ASC, sort_order ASC, label ASC
  `).all() as any[];

  const lookups: Record<string, any[]> = {};
  for (const row of lookupRows) {
    if (!lookups[row.list_key]) lookups[row.list_key] = [];
    lookups[row.list_key].push(row);
  }

  res.json({ cities, agencies, serviceTypes, categories, lookups });
});

apiRouter.post('/public/quote', (req, res) => {
  const { originCityId, destinationCityId, serviceTypeId, categoryId, totalWeightKg, insuranceOpted, declaredValueXof } = req.body || {};
  if (!originCityId || !destinationCityId || !serviceTypeId) {
    res.status(400).json({ error: 'Ville départ, destination et type de service requis.' });
    return;
  }
  const quote = calculateQuote({
    originCityId,
    destinationCityId,
    serviceTypeId,
    categoryId: categoryId || null,
    totalWeightKg: Number(totalWeightKg) || 1,
    insuranceOpted: Boolean(insuranceOpted),
    declaredValueXof: Number(declaredValueXof) || 0,
  });
  res.json({ quote });
});

apiRouter.post('/public/requests', (req, res) => {
  const body = req.body || {};
  const required = ['requesterName', 'requesterPhone', 'originAgencyId', 'destinationCityId', 'receptionMode', 'deliveryMode', 'recipientName', 'recipientPhone', 'serviceTypeId', 'categoryId'];
  for (const field of required) {
    if (!body[field]) {
      res.status(400).json({ error: `Champ obligatoire manquant : ${field}` });
      return;
    }
  }

  const reqId = uuid();
  let requestNumber = '';
  const tx = db.transaction(() => {
    requestNumber = nextSequence('DEM');
    db.prepare(`
      INSERT INTO shipment_requests (
        id, company_id, request_number, requester_name, requester_phone,
        origin_agency_id, destination_city_id, reception_mode, delivery_mode,
        pickup_address, pickup_date, pickup_slot, recipient_name, recipient_phone,
        recipient_address, service_type_id, category_id, estimated_weight_kg, declared_notes, status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', ?)
    `).run(
      reqId, COMPANY_ID, requestNumber, body.requesterName, body.requesterPhone,
      body.originAgencyId, body.destinationCityId, body.receptionMode, body.deliveryMode,
      body.pickupAddress || null, body.pickupDate || null, body.pickupSlot || null,
      body.recipientName, body.recipientPhone, body.recipientAddress || null,
      body.serviceTypeId, body.categoryId, Number(body.estimatedWeightKg) || 1,
      body.declaredNotes || null, nowIso()
    );
  });
  tx();

  res.status(201).json({ id: reqId, requestNumber });
});

apiRouter.get('/public/tracking/:code', (req, res) => {
  const code = String(req.params.code || '').trim().toUpperCase();
  if (!code) {
    res.status(400).json({ error: 'Numéro de suivi requis.' });
    return;
  }

  // Try individual package tracking first
  const pkg = db.prepare(`
    SELECT p.id, p.tracking_number, p.description, p.weight_kg, p.is_fragile,
      p.logistic_status, p.financial_status, p.delivery_status, p.updated_at, p.created_at,
      cat.name AS category_name,
      s.tracking_number AS shipment_tracking, s.delivery_mode, s.reception_mode, s.insurance_opted,
      orig.name AS origin_agency_name, oc.name AS origin_city_name,
      dest.name AS destination_agency_name, dc.name AS destination_city_name,
      cur.name AS current_agency_name,
      srv.name AS service_name, srv.estimated_hours
    FROM packages p
    JOIN shipments s ON s.id = p.shipment_id
    JOIN package_categories cat ON cat.id = p.category_id
    JOIN agencies orig ON orig.id = s.origin_agency_id
    JOIN cities oc ON oc.id = orig.city_id
    JOIN agencies dest ON dest.id = s.destination_agency_id
    JOIN cities dc ON dc.id = s.destination_city_id
    JOIN service_types srv ON srv.id = s.service_type_id
    LEFT JOIN agencies cur ON cur.id = p.current_agency_id
    WHERE UPPER(p.tracking_number) = ?
  `).get(code) as Record<string, any> | undefined;

  if (pkg) {
    const events = db.prepare(`
      SELECT pe.id, pe.event_type, pe.previous_status, pe.new_status, pe.notes, pe.created_at,
        a.name AS agency_name
      FROM package_events pe
      LEFT JOIN agencies a ON a.id = pe.agency_id
      WHERE pe.package_id = ? AND pe.is_public = 1
      ORDER BY pe.created_at ASC
    `).all(pkg.id);

    res.json({ type: 'PACKAGE', package: pkg, events, statusLabels: LOGISTIC_STATUS_LABELS });
    return;
  }

  // Try shipment-level summary tracking (EXP-...)
  const shipment = db.prepare(`
    SELECT s.id, s.tracking_number, s.status, s.delivery_mode, s.reception_mode, s.created_at,
      orig.name AS origin_agency_name, oc.name AS origin_city_name,
      dest.name AS destination_agency_name, dc.name AS destination_city_name,
      srv.name AS service_name
    FROM shipments s
    JOIN agencies orig ON orig.id = s.origin_agency_id
    JOIN cities oc ON oc.id = orig.city_id
    JOIN agencies dest ON dest.id = s.destination_agency_id
    JOIN cities dc ON dc.id = s.destination_city_id
    JOIN service_types srv ON srv.id = s.service_type_id
    WHERE UPPER(s.tracking_number) = ?
  `).get(code) as Record<string, any> | undefined;

  if (shipment) {
    const packages = db.prepare(`
      SELECT p.tracking_number, p.description, p.weight_kg, p.logistic_status, p.delivery_status,
        cat.name AS category_name, cur.name AS current_agency_name
      FROM packages p
      JOIN package_categories cat ON cat.id = p.category_id
      LEFT JOIN agencies cur ON cur.id = p.current_agency_id
      WHERE p.shipment_id = ?
    `).all(shipment.id);
    res.json({ type: 'SHIPMENT', shipment, packages, statusLabels: LOGISTIC_STATUS_LABELS });
    return;
  }

  res.status(404).json({ error: `Aucun colis ou expédition trouvé pour « ${code} ».` });
});

// ============================================================
// PROTECTED WORKSPACE ENDPOINTS
// ============================================================
apiRouter.use(requireAuth);

// Dashboard scoped metrics
apiRouter.get('/dashboard', (req: AuthedRequest, res) => {
  const user = req.user!;

  let pkgWhere = '1=1';
  const params: unknown[] = [];

  if (user.account_type === 'CUSTOMER' && user.customer_id) {
    pkgWhere = 's.sender_customer_id = ?';
    params.push(user.customer_id);
  } else if (user.account_type === 'PARTNER' && user.partner_id) {
    pkgWhere = `p.id IN (SELECT mp.package_id FROM manifest_packages mp JOIN partner_manifests pm ON pm.id = mp.manifest_id WHERE pm.partner_id = ?)`;
    params.push(user.partner_id);
  } else if (!isAdmin(user) && user.agency_ids.length > 0) {
    const ph = user.agency_ids.map(() => '?').join(',');
    pkgWhere = `(s.origin_agency_id IN (${ph}) OR s.destination_agency_id IN (${ph}) OR p.current_agency_id IN (${ph}))`;
    params.push(...user.agency_ids, ...user.agency_ids, ...user.agency_ids);
  }

  const totalPackages = (db.prepare(`SELECT COUNT(*) AS c FROM packages p JOIN shipments s ON s.id = p.shipment_id WHERE ${pkgWhere}`).get(...params) as { c: number }).c;
  const totalWeightKg = (db.prepare(`SELECT COALESCE(SUM(p.weight_kg), 0) AS w FROM packages p JOIN shipments s ON s.id = p.shipment_id WHERE ${pkgWhere}`).get(...params) as { w: number }).w;
  const inTransitCount = (db.prepare(`SELECT COUNT(*) AS c FROM packages p JOIN shipments s ON s.id = p.shipment_id WHERE ${pkgWhere} AND p.logistic_status IN ('HANDED_TO_PARTNER','IN_TRANSIT')`).get(...params) as { c: number }).c;
  const storedCount = (db.prepare(`SELECT COUNT(*) AS c FROM packages p JOIN shipments s ON s.id = p.shipment_id WHERE ${pkgWhere} AND p.logistic_status = 'STORED'`).get(...params) as { c: number }).c;
  const outForDeliveryCount = (db.prepare(`SELECT COUNT(*) AS c FROM packages p JOIN shipments s ON s.id = p.shipment_id WHERE ${pkgWhere} AND p.logistic_status = 'OUT_FOR_DELIVERY'`).get(...params) as { c: number }).c;
  const deliveredCount = (db.prepare(`SELECT COUNT(*) AS c FROM packages p JOIN shipments s ON s.id = p.shipment_id WHERE ${pkgWhere} AND p.logistic_status = 'DELIVERED'`).get(...params) as { c: number }).c;
  const totalShipments = (db.prepare(`SELECT COUNT(DISTINCT s.id) AS c FROM packages p JOIN shipments s ON s.id = p.shipment_id WHERE ${pkgWhere}`).get(...params) as { c: number }).c;
  const insuredShipments = (db.prepare(`SELECT COUNT(DISTINCT s.id) AS c FROM packages p JOIN shipments s ON s.id = p.shipment_id WHERE ${pkgWhere} AND s.insurance_opted = 1`).get(...params) as { c: number }).c;

  let invWhere = '1=1';
  const invParams: unknown[] = [];
  if (user.account_type === 'CUSTOMER' && user.customer_id) {
    invWhere = 'i.customer_id = ?';
    invParams.push(user.customer_id);
  }
  const financeStats = user.account_type === 'PARTNER'
    ? { total_billed: 0, total_paid: 0, insurance_total: 0 }
    : (db.prepare(`SELECT COALESCE(SUM(total_xof), 0) AS total_billed, COALESCE(SUM(paid_xof), 0) AS total_paid, COALESCE(SUM(insurance_xof), 0) AS insurance_total FROM invoices i WHERE ${invWhere} AND i.status != 'CANCELLED'`).get(...invParams) as { total_billed: number; total_paid: number; insurance_total: number });

  const pendingRequests = user.account_type === 'INTERNAL'
    ? (() => {
        if (!isAdmin(user) && user.agency_ids.length > 0) {
          const ph = user.agency_ids.map(() => '?').join(',');
          return (db.prepare(`SELECT COUNT(*) AS c FROM shipment_requests WHERE status = 'PENDING' AND origin_agency_id IN (${ph})`).get(...user.agency_ids) as { c: number }).c;
        }
        return (db.prepare(`SELECT COUNT(*) AS c FROM shipment_requests WHERE status = 'PENDING'`).get() as { c: number }).c;
      })()
    : 0;

  const openClaims = user.account_type === 'INTERNAL'
    ? (db.prepare(`SELECT COUNT(*) AS c FROM claims WHERE status IN ('OPEN','INVESTIGATING')`).get() as { c: number }).c
    : 0;

  const totalCustomers = user.account_type === 'INTERNAL'
    ? (db.prepare(`SELECT COUNT(*) AS c FROM customers WHERE is_active = 1`).get() as { c: number }).c
    : 0;

  const activeManifests = (() => {
    if (user.account_type === 'PARTNER' && user.partner_id) {
      return (db.prepare(`SELECT COUNT(*) AS c FROM partner_manifests WHERE partner_id = ? AND status IN ('DISPATCHED','IN_TRANSIT')`).get(user.partner_id) as { c: number }).c;
    }
    if (user.account_type === 'CUSTOMER' && user.customer_id) {
      return (db.prepare(`
        SELECT COUNT(DISTINCT pm.id) AS c FROM partner_manifests pm
        JOIN manifest_packages mp ON mp.manifest_id = pm.id
        JOIN packages p ON p.id = mp.package_id
        JOIN shipments s ON s.id = p.shipment_id
        WHERE s.sender_customer_id = ? AND pm.status IN ('DISPATCHED','IN_TRANSIT')
      `).get(user.customer_id) as { c: number }).c;
    }
    if (!isAdmin(user) && user.agency_ids.length > 0) {
      const ph = user.agency_ids.map(() => '?').join(',');
      return (db.prepare(`SELECT COUNT(*) AS c FROM partner_manifests WHERE status IN ('DISPATCHED','IN_TRANSIT') AND (origin_agency_id IN (${ph}) OR destination_agency_id IN (${ph}))`).get(...user.agency_ids, ...user.agency_ids) as { c: number }).c;
    }
    return (db.prepare(`SELECT COUNT(*) AS c FROM partner_manifests WHERE status IN ('DISPATCHED','IN_TRANSIT')`).get() as { c: number }).c;
  })();

  const statusBreakdown = db.prepare(`
    SELECT p.logistic_status AS status, COUNT(*) AS count, COALESCE(SUM(p.weight_kg), 0) AS weight_kg
    FROM packages p
    JOIN shipments s ON s.id = p.shipment_id
    WHERE ${pkgWhere}
    GROUP BY p.logistic_status
    ORDER BY count DESC
  `).all(...params);

  const categoryBreakdown = db.prepare(`
    SELECT cat.name, cat.code, COUNT(*) AS count, COALESCE(SUM(p.weight_kg), 0) AS weight_kg
    FROM packages p
    JOIN shipments s ON s.id = p.shipment_id
    JOIN package_categories cat ON cat.id = p.category_id
    WHERE ${pkgWhere}
    GROUP BY cat.id
    ORDER BY count DESC
  `).all(...params);

  const routeBreakdown = db.prepare(`
    SELECT oc.name || ' → ' || dc.name AS route_name,
      COUNT(DISTINCT s.id) AS shipments_count,
      COUNT(p.id) AS packages_count,
      COALESCE(SUM(p.weight_kg), 0) AS weight_kg
    FROM packages p
    JOIN shipments s ON s.id = p.shipment_id
    JOIN agencies oa ON oa.id = s.origin_agency_id
    JOIN cities oc ON oc.id = oa.city_id
    JOIN cities dc ON dc.id = s.destination_city_id
    WHERE ${pkgWhere}
    GROUP BY oc.id, dc.id
    ORDER BY packages_count DESC
  `).all(...params);

  const serviceBreakdown = db.prepare(`
    SELECT srv.name, COUNT(p.id) AS count
    FROM packages p
    JOIN shipments s ON s.id = p.shipment_id
    JOIN service_types srv ON srv.id = s.service_type_id
    WHERE ${pkgWhere}
    GROUP BY srv.id
    ORDER BY count DESC
  `).all(...params);

  const warehouseStats = user.account_type === 'INTERNAL'
    ? (() => {
        let whWhere = 'w.is_active = 1';
        const whParams: unknown[] = [];
        if (!isAdmin(user) && user.agency_ids.length > 0) {
          const ph = user.agency_ids.map(() => '?').join(',');
          whWhere += ` AND w.agency_id IN (${ph})`;
          whParams.push(...user.agency_ids);
        }
        return db.prepare(`
          SELECT w.id, w.name, w.code, a.name AS agency_name,
            COALESCE(SUM(sl.max_capacity), 0) AS total_capacity,
            COALESCE(SUM(sl.current_count), 0) AS used_capacity,
            (SELECT COUNT(*) FROM packages pk WHERE pk.current_warehouse_id = w.id) AS packages_count
          FROM warehouses w
          JOIN agencies a ON a.id = w.agency_id
          LEFT JOIN storage_locations sl ON sl.warehouse_id = w.id AND sl.is_active = 1
          WHERE ${whWhere}
          GROUP BY w.id
          ORDER BY packages_count DESC
        `).all(...whParams);
      })()
    : [];

  const paymentMethodBreakdown = user.account_type === 'PARTNER'
    ? []
    : db.prepare(`
        SELECT pay.provider, pay.method, COUNT(*) AS tx_count, COALESCE(SUM(pay.amount_xof), 0) AS total_xof
        FROM payments pay
        JOIN invoices i ON i.id = pay.invoice_id
        WHERE ${invWhere} AND pay.status = 'CONFIRMED'
        GROUP BY pay.provider, pay.method
        ORDER BY total_xof DESC
      `).all(...invParams);

  const otpStats = {
    total_deliveries: (db.prepare(`
      SELECT COUNT(*) AS c FROM deliveries d
      JOIN packages p ON p.id = d.package_id
      JOIN shipments s ON s.id = p.shipment_id
      WHERE ${pkgWhere}
    `).get(...params) as { c: number }).c,
    otp_verified_count: (db.prepare(`
      SELECT COUNT(*) AS c FROM delivery_otps otp
      JOIN packages p ON p.id = otp.package_id
      JOIN shipments s ON s.id = p.shipment_id
      WHERE ${pkgWhere} AND otp.is_used = 1 AND otp.verified_at IS NOT NULL
    `).get(...params) as { c: number }).c,
    failed_attempts_count: (db.prepare(`
      SELECT COUNT(*) AS c FROM delivery_attempts da
      JOIN deliveries d ON d.id = da.delivery_id
      JOIN packages p ON p.id = d.package_id
      JOIN shipments s ON s.id = p.shipment_id
      WHERE ${pkgWhere} AND da.outcome != 'SUCCESS'
    `).get(...params) as { c: number }).c,
  };

  const recentEvents = db.prepare(`
    SELECT pe.id, pe.event_type, pe.new_status, pe.actor_name, pe.notes, pe.created_at,
      p.tracking_number, a.name AS agency_name
    FROM package_events pe
    JOIN packages p ON p.id = pe.package_id
    JOIN shipments s ON s.id = p.shipment_id
    LEFT JOIN agencies a ON a.id = pe.agency_id
    WHERE ${pkgWhere}
    ORDER BY pe.created_at DESC
    LIMIT 10
  `).all(...params);

  res.json({
    metrics: {
      totalPackages,
      totalWeightKg: Math.round(totalWeightKg * 10) / 10,
      totalShipments,
      insuredShipments,
      inTransitCount,
      storedCount,
      outForDeliveryCount,
      deliveredCount,
      totalBilledXof: financeStats.total_billed,
      totalPaidXof: financeStats.total_paid,
      insuranceTotalXof: financeStats.insurance_total,
      receivablesXof: Math.max(0, financeStats.total_billed - financeStats.total_paid),
      collectionRatePercent: financeStats.total_billed > 0 ? Math.round((financeStats.total_paid / financeStats.total_billed) * 100) : 0,
      pendingRequests,
      openClaims,
      totalCustomers,
      activeManifests,
      ...otpStats,
    },
    statusBreakdown,
    categoryBreakdown,
    routeBreakdown,
    serviceBreakdown,
    warehouseStats,
    paymentMethodBreakdown,
    recentEvents,
  });
});

// ============================================================
// SHIPMENTS & ONLINE REQUESTS
// ============================================================
apiRouter.get('/requests', (req: AuthedRequest, res) => {
  const user = req.user!;
  if (user.account_type !== 'INTERNAL') {
    res.json({ requests: [] });
    return;
  }
  let where = '1=1';
  const params: unknown[] = [];
  if (!isAdmin(user) && user.agency_ids.length > 0) {
    const ph = user.agency_ids.map(() => '?').join(',');
    where = `sr.origin_agency_id IN (${ph})`;
    params.push(...user.agency_ids);
  }
  const rows = db.prepare(`
    SELECT sr.*, oa.name AS origin_agency_name, dc.name AS destination_city_name,
      st.name AS service_name, pc.name AS category_name
    FROM shipment_requests sr
    JOIN agencies oa ON oa.id = sr.origin_agency_id
    JOIN cities dc ON dc.id = sr.destination_city_id
    JOIN service_types st ON st.id = sr.service_type_id
    JOIN package_categories pc ON pc.id = sr.category_id
    WHERE ${where}
    ORDER BY sr.created_at DESC
  `).all(...params);
  res.json({ requests: rows });
});

apiRouter.get('/shipments', (req: AuthedRequest, res) => {
  const user = req.user!;
  let where = '1=1';
  const params: unknown[] = [];

  if (user.account_type === 'CUSTOMER' && user.customer_id) {
    where = 's.sender_customer_id = ?';
    params.push(user.customer_id);
  } else if (!isAdmin(user) && user.account_type === 'INTERNAL' && user.agency_ids.length > 0) {
    const ph = user.agency_ids.map(() => '?').join(',');
    where = `(s.origin_agency_id IN (${ph}) OR s.destination_agency_id IN (${ph}))`;
    params.push(...user.agency_ids, ...user.agency_ids);
  }

  const shipments = db.prepare(`
    SELECT s.*,
      c.full_name AS sender_name, c.reference AS sender_ref, c.customer_type,
      oa.name AS origin_agency_name, oa.code AS origin_agency_code,
      da.name AS destination_agency_name, dc.name AS destination_city_name,
      srv.name AS service_name,
      inv.invoice_number, inv.status AS invoice_status, inv.paid_xof,
      (SELECT COUNT(*) FROM packages p WHERE p.shipment_id = s.id) AS package_count
    FROM shipments s
    JOIN customers c ON c.id = s.sender_customer_id
    JOIN agencies oa ON oa.id = s.origin_agency_id
    JOIN agencies da ON da.id = s.destination_agency_id
    JOIN cities dc ON dc.id = s.destination_city_id
    JOIN service_types srv ON srv.id = s.service_type_id
    LEFT JOIN invoices inv ON inv.shipment_id = s.id
    WHERE ${where}
    ORDER BY s.created_at DESC
  `).all(...params);

  res.json({ shipments });
});

apiRouter.post('/shipments', requirePermission('shipment.create'), (req: AuthedRequest, res) => {
  const user = req.user!;
  const body = req.body || {};

  if (!body.senderCustomerId || !body.originAgencyId || !body.destinationAgencyId || !body.serviceTypeId || !Array.isArray(body.packages) || body.packages.length === 0) {
    res.status(400).json({ error: 'Client, agences, service et au moins un colis sont requis.' });
    return;
  }

  // Scope check: non-admin agency user can only create in their assigned agency
  if (!isAdmin(user) && user.agency_ids.length > 0 && !user.agency_ids.includes(body.originAgencyId)) {
    res.status(403).json({ error: 'Vous ne pouvez créer une expédition que dans votre agence affectée.' });
    return;
  }

  const originAgency = db.prepare('SELECT id, code, name, city_id FROM agencies WHERE id = ?').get(body.originAgencyId) as { id: string; code: string; name: string; city_id: string } | undefined;
  const destAgency = db.prepare('SELECT id, code, city_id FROM agencies WHERE id = ?').get(body.destinationAgencyId) as { id: string; code: string; city_id: string } | undefined;
  if (!originAgency || !destAgency) {
    res.status(400).json({ error: 'Agence origine ou destination introuvable.' });
    return;
  }

  const totalWeightKg = body.packages.reduce((sum: number, p: any) => sum + (Number(p.weightKg) || 1), 0);
  const firstCatId = body.packages[0]?.categoryId || null;
  const insuranceOpted = Boolean(body.insuranceOpted);
  const declaredValueXof = insuranceOpted ? Number(body.declaredValueXof) || 0 : 0;

  const quote = calculateQuote({
    originCityId: originAgency.city_id,
    destinationCityId: destAgency.city_id,
    serviceTypeId: body.serviceTypeId,
    categoryId: firstCatId,
    totalWeightKg,
    insuranceOpted,
    declaredValueXof,
  });

  if (!quote.found) {
    res.status(400).json({ error: 'Aucun tarif fixe configuré pour cette liaison et ce service. Configurez une règle tarifaire avant de valider.' });
    return;
  }

  const t = nowIso();
  const shipmentId = uuid();
  let trackingNumber = '';
  let invoiceNumber = '';
  const createdPackageNumbers: string[] = [];

  const tx = db.transaction(() => {
    trackingNumber = nextSequence('EXP', originAgency.code);
    invoiceNumber = nextSequence('FAC', originAgency.code);

    const paymentTiming = String(body.paymentTiming || 'BEFORE_SHIPMENT').trim();
    const isDeferredPayment = paymentTiming === 'AFTER_DELIVERY' || paymentTiming.includes('POST') || paymentTiming.includes('AFTER');
    const initialFinancialStatus = isDeferredPayment ? 'POSTPAID_DUE' : 'UNPAID';
    const initialLogisticStatus = body.receptionMode === 'HOME_PICKUP' ? 'AWAITING_PICKUP' : 'RECEIVED_AT_AGENCY';

    // Default transit location in origin warehouse if dropped at agency
    const originWh = db.prepare('SELECT id FROM warehouses WHERE agency_id = ? AND is_active = 1 LIMIT 1').get(originAgency.id) as { id: string } | undefined;
    const transitLoc = originWh
      ? (db.prepare(`SELECT id FROM storage_locations WHERE warehouse_id = ? AND location_type = 'TRANSIT' AND is_active = 1 LIMIT 1`).get(originWh.id) as { id: string } | undefined)
      : undefined;

    const snapshot = {
      ruleId: quote.ruleId,
      ruleName: quote.ruleName,
      basePriceXof: quote.basePriceXof,
      weightChargeXof: quote.weightChargeXof,
      totalWeightKg,
      insuranceOpted,
      declaredValueXof,
      insuranceRatePercent: quote.insuranceRatePercent,
      insuranceFeeXof: quote.insuranceFeeXof,
      lockedAt: t,
    };

    db.prepare(`
      INSERT INTO shipments (
        id, company_id, tracking_number, request_id, sender_customer_id, origin_agency_id, destination_agency_id,
        destination_city_id, service_type_id, reception_mode, delivery_mode, pickup_address,
        recipient_name, recipient_phone, recipient_address, payment_timing,
        insurance_opted, declared_value_xof, insurance_rate_percent, insurance_fee_xof,
        base_tariff_xof, total_amount_xof, pricing_snapshot_json, status, created_by, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'VALIDATED', ?, ?)
    `).run(
      shipmentId, COMPANY_ID, trackingNumber, body.requestId || null, body.senderCustomerId,
      originAgency.id, destAgency.id, destAgency.city_id, body.serviceTypeId,
      body.receptionMode || 'AGENCY_DROP', body.deliveryMode || 'AGENCY_PICKUP',
      body.pickupAddress || null, body.recipientName, body.recipientPhone, body.recipientAddress || null,
      paymentTiming, insuranceOpted ? 1 : 0, declaredValueXof, quote.insuranceRatePercent, quote.insuranceFeeXof,
      quote.baseTariffXof, quote.totalAmountXof, JSON.stringify(snapshot), user.id, t
    );

    if (body.requestId) {
      db.prepare(`UPDATE shipment_requests SET status = 'CONVERTED', converted_shipment_id = ? WHERE id = ?`).run(shipmentId, body.requestId);
    }

    for (const pkgInput of body.packages) {
      const pkgId = uuid();
      const pkgTracking = nextSequence('COL', originAgency.code);
      createdPackageNumbers.push(pkgTracking);

      const curWhId = initialLogisticStatus === 'RECEIVED_AT_AGENCY' && originWh ? originWh.id : null;
      const curLocId = initialLogisticStatus === 'RECEIVED_AT_AGENCY' && transitLoc ? transitLoc.id : null;

      db.prepare(`
        INSERT INTO packages (
          id, shipment_id, tracking_number, barcode_value, category_id, description,
          weight_kg, length_cm, width_cm, height_cm, is_fragile,
          logistic_status, current_agency_id, current_warehouse_id, current_location_id,
          financial_status, delivery_status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', ?, ?)
      `).run(
        pkgId, shipmentId, pkgTracking, pkgTracking, pkgInput.categoryId, pkgInput.description || 'Colis',
        Number(pkgInput.weightKg) || 1, Number(pkgInput.lengthCm) || 30, Number(pkgInput.widthCm) || 25, Number(pkgInput.heightCm) || 20,
        pkgInput.isFragile ? 1 : 0, initialLogisticStatus,
        originAgency.id, curWhId, curLocId, initialFinancialStatus, t, t
      );

      if (curLocId) {
        db.prepare('UPDATE storage_locations SET current_count = current_count + 1 WHERE id = ?').run(curLocId);
        db.prepare(`
          INSERT INTO stock_movements (id, package_id, movement_type, to_warehouse_id, to_location_id, performed_by, performed_by_name, notes, created_at)
          VALUES (?, ?, 'INBOUND_SCAN', ?, ?, ?, ?, ?, ?)
        `).run(uuid(), pkgId, curWhId, curLocId, user.id, `${user.first_name} ${user.last_name}`, 'Réception comptoir & entrée en zone de transit', t);
      }

      if (Array.isArray(pkgInput.items)) {
        for (const item of pkgInput.items) {
          if (!item.name) continue;
          db.prepare(`INSERT INTO package_items (id, package_id, name, quantity, unit_value_xof, weight_kg, notes) VALUES (?, ?, ?, ?, ?, ?, ?)`)
            .run(uuid(), pkgId, item.name, Number(item.quantity) || 1, Number(item.unitValueXof) || 0, Number(item.weightKg) || 0, item.notes || null);
        }
      }

      db.prepare(`
        INSERT INTO package_events (id, package_id, event_type, previous_status, new_status, agency_id, warehouse_id, location_id, actor_user_id, actor_name, notes, is_public, created_at)
        VALUES (?, ?, 'CREATED', null, ?, ?, ?, ?, ?, ?, ?, 1, ?)
      `).run(
        uuid(), pkgId, initialLogisticStatus, originAgency.id, curWhId, curLocId,
        user.id, `${user.first_name} ${user.last_name}`,
        initialLogisticStatus === 'AWAITING_PICKUP' ? 'Enlèvement à domicile programmé' : `Colis réceptionné en agence (${originAgency.name || originAgency.code})`,
        t
      );
    }

    // Create Invoice atomically
    const dueDate = paymentTiming === 'AFTER_DELIVERY'
      ? new Date(Date.now() + 86400000 * 15).toISOString().slice(0, 10)
      : t.slice(0, 10);

    db.prepare(`
      INSERT INTO invoices (id, company_id, invoice_number, shipment_id, customer_id, subtotal_xof, insurance_xof, total_xof, paid_xof, payment_timing, status, due_date, issued_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 'ISSUED', ?, ?)
    `).run(uuid(), COMPANY_ID, invoiceNumber, shipmentId, body.senderCustomerId, quote.baseTariffXof, quote.insuranceFeeXof, quote.totalAmountXof, paymentTiming, dueDate, t);

    writeAuditLog({
      companyId: COMPANY_ID,
      user,
      action: 'SHIPMENT_CREATED',
      entityType: 'SHIPMENT',
      entityId: shipmentId,
      newValues: { trackingNumber, invoiceNumber, packages: createdPackageNumbers, totalAmountXof: quote.totalAmountXof },
      ipAddress: req.ip,
    });
  });

  tx();
  res.status(201).json({ shipmentId, trackingNumber, invoiceNumber, packages: createdPackageNumbers, totalAmountXof: quote.totalAmountXof });
});

// ============================================================
// PACKAGES & CONTROLLED STATE TRANSITIONS + QR CODE
// ============================================================
apiRouter.get('/packages', (req: AuthedRequest, res) => {
  const user = req.user!;
  const q = String(req.query.q || '').trim().toLowerCase();
  const statusFilter = String(req.query.status || '').trim();

  let where = '1=1';
  const params: unknown[] = [];

  if (user.account_type === 'CUSTOMER' && user.customer_id) {
    where += ' AND s.sender_customer_id = ?';
    params.push(user.customer_id);
  } else if (user.account_type === 'PARTNER' && user.partner_id) {
    where += ` AND p.id IN (SELECT mp.package_id FROM manifest_packages mp JOIN partner_manifests pm ON pm.id = mp.manifest_id WHERE pm.partner_id = ?)`;
    params.push(user.partner_id);
  } else if (!isAdmin(user) && user.agency_ids.length > 0) {
    const ph = user.agency_ids.map(() => '?').join(',');
    where += ` AND (s.origin_agency_id IN (${ph}) OR s.destination_agency_id IN (${ph}) OR p.current_agency_id IN (${ph}))`;
    params.push(...user.agency_ids, ...user.agency_ids, ...user.agency_ids);
  }

  if (statusFilter && statusFilter !== 'ALL') {
    where += ' AND p.logistic_status = ?';
    params.push(statusFilter);
  }

  if (q) {
    where += ` AND (LOWER(p.tracking_number) LIKE ? OR LOWER(s.tracking_number) LIKE ? OR LOWER(c.full_name) LIKE ? OR LOWER(s.recipient_name) LIKE ? OR LOWER(p.description) LIKE ? OR LOWER(COALESCE(sl.code,'')) LIKE ?)`;
    const like = `%${q}%`;
    params.push(like, like, like, like, like, like);
  }

  const rows = db.prepare(`
    SELECT p.*,
      cat.name AS category_name, cat.code AS category_code,
      s.tracking_number AS shipment_tracking, s.delivery_mode, s.reception_mode, s.payment_timing,
      s.recipient_name, s.recipient_phone, s.recipient_address,
      c.full_name AS sender_name, c.reference AS sender_ref,
      oa.name AS origin_agency_name, da.name AS destination_agency_name, dc.name AS destination_city_name,
      ca.name AS current_agency_name, cw.name AS current_warehouse_name,
      sl.code AS current_location_code, sl.name AS current_location_name
    FROM packages p
    JOIN shipments s ON s.id = p.shipment_id
    JOIN customers c ON c.id = s.sender_customer_id
    JOIN package_categories cat ON cat.id = p.category_id
    JOIN agencies oa ON oa.id = s.origin_agency_id
    JOIN agencies da ON da.id = s.destination_agency_id
    JOIN cities dc ON dc.id = s.destination_city_id
    LEFT JOIN agencies ca ON ca.id = p.current_agency_id
    LEFT JOIN warehouses cw ON cw.id = p.current_warehouse_id
    LEFT JOIN storage_locations sl ON sl.id = p.current_location_id
    WHERE ${where}
    ORDER BY p.updated_at DESC
  `).all(...params) as Record<string, any>[];

  const enriched = rows.map(r => ({
    ...r,
    current_location_path: getLocationPath(r.current_location_id),
    allowed_next_statuses: ALLOWED_TRANSITIONS[r.logistic_status] || [],
  }));

  res.json({ packages: enriched, statusLabels: LOGISTIC_STATUS_LABELS });
});

apiRouter.get('/packages/:id', async (req: AuthedRequest, res, next) => {
  try {
    const user = req.user!;
    let scopeWhere = 'p.id = ?';
    const scopeParams: unknown[] = [req.params.id];

    if (user.account_type === 'CUSTOMER' && user.customer_id) {
      scopeWhere += ' AND s.sender_customer_id = ?';
      scopeParams.push(user.customer_id);
    } else if (user.account_type === 'PARTNER' && user.partner_id) {
      scopeWhere += ` AND p.id IN (SELECT mp.package_id FROM manifest_packages mp JOIN partner_manifests pm ON pm.id = mp.manifest_id WHERE pm.partner_id = ?)`;
      scopeParams.push(user.partner_id);
    } else if (!isAdmin(user) && user.agency_ids.length > 0) {
      const ph = user.agency_ids.map(() => '?').join(',');
      scopeWhere += ` AND (s.origin_agency_id IN (${ph}) OR s.destination_agency_id IN (${ph}) OR p.current_agency_id IN (${ph}))`;
      scopeParams.push(...user.agency_ids, ...user.agency_ids, ...user.agency_ids);
    }

    const pkg = db.prepare(`
      SELECT p.*,
        cat.name AS category_name,
        s.tracking_number AS shipment_tracking, s.delivery_mode, s.reception_mode, s.payment_timing,
        s.recipient_name, s.recipient_phone, s.recipient_address, s.total_amount_xof, s.insurance_opted, s.declared_value_xof,
        c.full_name AS sender_name, c.phone AS sender_phone, c.reference AS sender_ref,
        oa.name AS origin_agency_name, da.name AS destination_agency_name, dc.name AS destination_city_name,
        ca.name AS current_agency_name, cw.name AS current_warehouse_name,
        sl.code AS current_location_code, sl.name AS current_location_name,
        srv.name AS service_name
      FROM packages p
      JOIN shipments s ON s.id = p.shipment_id
      JOIN customers c ON c.id = s.sender_customer_id
      JOIN package_categories cat ON cat.id = p.category_id
      JOIN agencies oa ON oa.id = s.origin_agency_id
      JOIN agencies da ON da.id = s.destination_agency_id
      JOIN cities dc ON dc.id = s.destination_city_id
      JOIN service_types srv ON srv.id = s.service_type_id
      LEFT JOIN agencies ca ON ca.id = p.current_agency_id
      LEFT JOIN warehouses cw ON cw.id = p.current_warehouse_id
      LEFT JOIN storage_locations sl ON sl.id = p.current_location_id
      WHERE ${scopeWhere}
    `).get(...scopeParams) as Record<string, any> | undefined;

    if (!pkg) {
      res.status(404).json({ error: 'Colis introuvable ou hors de votre périmètre.' });
      return;
    }

    const items = db.prepare('SELECT * FROM package_items WHERE package_id = ?').all(pkg.id);
    const events = db.prepare(`
      SELECT pe.*, a.name AS agency_name, sl.code AS location_code
      FROM package_events pe
      LEFT JOIN agencies a ON a.id = pe.agency_id
      LEFT JOIN storage_locations sl ON sl.id = pe.location_id
      WHERE pe.package_id = ?
      ORDER BY pe.created_at DESC
    `).all(pkg.id);
    const movements = db.prepare(`
      SELECT sm.*,
        fw.name AS from_warehouse_name, fl.code AS from_location_code,
        tw.name AS to_warehouse_name, tl.code AS to_location_code
      FROM stock_movements sm
      LEFT JOIN warehouses fw ON fw.id = sm.from_warehouse_id
      LEFT JOIN storage_locations fl ON fl.id = sm.from_location_id
      LEFT JOIN warehouses tw ON tw.id = sm.to_warehouse_id
      LEFT JOIN storage_locations tl ON tl.id = sm.to_location_id
      WHERE sm.package_id = ?
      ORDER BY sm.created_at DESC
    `).all(pkg.id);

    const qrDataUrl = await QRCode.toDataURL(pkg.tracking_number, { width: 180, margin: 1 });

    res.json({
      package: {
        ...pkg,
        current_location_path: getLocationPath(pkg.current_location_id),
        allowed_next_statuses: ALLOWED_TRANSITIONS[pkg.logistic_status] || [],
      },
      items,
      events,
      movements,
      qrDataUrl,
      statusLabels: LOGISTIC_STATUS_LABELS,
    });
  } catch (err) {
    next(err);
  }
});

apiRouter.post('/packages/:id/transition', requirePermission('package.scan'), (req: AuthedRequest, res) => {
  const user = req.user!;
  const { targetStatus, notes, agencyId } = req.body || {};

  if (targetStatus === 'DELIVERED') {
    res.status(400).json({
      error: 'La confirmation finale de livraison (Livré) nécessite la validation du code OTP dans le module Livraisons.',
    });
    return;
  }

  const pkg = db.prepare(`
    SELECT p.*, s.origin_agency_id, s.destination_agency_id
    FROM packages p JOIN shipments s ON s.id = p.shipment_id
    WHERE p.id = ?
  `).get(req.params.id) as Record<string, any> | undefined;
  if (!pkg) {
    res.status(404).json({ error: 'Colis introuvable.' });
    return;
  }

  if (user.account_type === 'PARTNER' && user.partner_id) {
    const linked = db.prepare(`
      SELECT 1 FROM manifest_packages mp JOIN partner_manifests pm ON pm.id = mp.manifest_id
      WHERE mp.package_id = ? AND pm.partner_id = ? LIMIT 1
    `).get(pkg.id, user.partner_id);
    if (!linked) {
      res.status(403).json({ error: 'Ce colis ne figure sur aucun de vos bordereaux.' });
      return;
    }
  } else if (!isAdmin(user) && user.agency_ids.length > 0) {
    const inScope =
      user.agency_ids.includes(pkg.origin_agency_id) ||
      user.agency_ids.includes(pkg.destination_agency_id) ||
      (pkg.current_agency_id && user.agency_ids.includes(pkg.current_agency_id));
    if (!inScope) {
      res.status(403).json({ error: 'Ce colis est hors de votre agence affectée.' });
      return;
    }
  }

  if (!targetStatus || !canTransition(pkg.logistic_status, targetStatus)) {
    res.status(400).json({
      error: `Transition interdite : impossible de passer directement de « ${LOGISTIC_STATUS_LABELS[pkg.logistic_status] || pkg.logistic_status} » à « ${LOGISTIC_STATUS_LABELS[targetStatus] || targetStatus} ».`,
    });
    return;
  }

  const t = nowIso();
  const nextAgencyId = agencyId || pkg.current_agency_id || user.default_agency_id;

  const tx = db.transaction(() => {
    let nextWhId = pkg.current_warehouse_id;
    let nextLocId = pkg.current_location_id;

    // If arriving at destination agency, move to destination transit zone
    if (targetStatus === 'ARRIVED_AT_DESTINATION') {
      const destWh = db.prepare('SELECT id FROM warehouses WHERE agency_id = ? AND is_active = 1 LIMIT 1').get(pkg.destination_agency_id) as { id: string } | undefined;
      const destTransit = destWh
        ? (db.prepare(`SELECT id FROM storage_locations WHERE warehouse_id = ? AND location_type = 'TRANSIT' AND is_active = 1 LIMIT 1`).get(destWh.id) as { id: string } | undefined)
        : undefined;
      if (pkg.current_location_id) {
        db.prepare('UPDATE storage_locations SET current_count = MAX(0, current_count - 1) WHERE id = ?').run(pkg.current_location_id);
      }
      nextWhId = destWh?.id || null;
      nextLocId = destTransit?.id || null;
      if (nextLocId) {
        db.prepare('UPDATE storage_locations SET current_count = current_count + 1 WHERE id = ?').run(nextLocId);
        db.prepare(`
          INSERT INTO stock_movements (id, package_id, movement_type, from_warehouse_id, from_location_id, to_warehouse_id, to_location_id, performed_by, performed_by_name, notes, created_at)
          VALUES (?, ?, 'DESTINATION_RECEIPT', ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(uuid(), pkg.id, pkg.current_warehouse_id, pkg.current_location_id, nextWhId, nextLocId, user.id, `${user.first_name} ${user.last_name}`, 'Arrivée en zone de transit destination', t);
      }
    } else if (['HANDED_TO_PARTNER', 'IN_TRANSIT', 'OUT_FOR_DELIVERY', 'RETURNING', 'RETURNED', 'DAMAGED_OR_LOST'].includes(targetStatus) && pkg.current_location_id) {
      db.prepare('UPDATE storage_locations SET current_count = MAX(0, current_count - 1) WHERE id = ?').run(pkg.current_location_id);
      db.prepare(`
        INSERT INTO stock_movements (id, package_id, movement_type, from_warehouse_id, from_location_id, performed_by, performed_by_name, notes, created_at)
        VALUES (?, ?, 'OUTBOUND_DISPATCH', ?, ?, ?, ?, ?, ?)
      `).run(uuid(), pkg.id, pkg.current_warehouse_id, pkg.current_location_id, user.id, `${user.first_name} ${user.last_name}`, `Sortie suite à transition (${LOGISTIC_STATUS_LABELS[targetStatus] || targetStatus})`, t);
      nextWhId = null;
      nextLocId = null;
    }

    const effectiveAgency = targetStatus === 'ARRIVED_AT_DESTINATION'
      ? pkg.destination_agency_id
      : nextAgencyId;

    db.prepare(`
      UPDATE packages SET logistic_status = ?, current_agency_id = ?, current_warehouse_id = ?, current_location_id = ?, updated_at = ?
      WHERE id = ?
    `).run(targetStatus, effectiveAgency, nextWhId, nextLocId, t, pkg.id);

    db.prepare(`
      INSERT INTO package_events (id, package_id, event_type, previous_status, new_status, agency_id, warehouse_id, location_id, actor_user_id, actor_name, notes, is_public, created_at)
      VALUES (?, ?, 'STATUS_CHANGE', ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
    `).run(uuid(), pkg.id, pkg.logistic_status, targetStatus, effectiveAgency, nextWhId, nextLocId, user.id, `${user.first_name} ${user.last_name}`, notes || LOGISTIC_STATUS_LABELS[targetStatus], t);

    writeAuditLog({
      companyId: COMPANY_ID,
      user,
      action: 'PACKAGE_STATUS_TRANSITION',
      entityType: 'PACKAGE',
      entityId: pkg.id,
      oldValues: { logistic_status: pkg.logistic_status },
      newValues: { logistic_status: targetStatus, notes },
      ipAddress: req.ip,
    });
  });

  tx();
  res.json({ ok: true, logistic_status: targetStatus });
});

// ============================================================
// WAREHOUSES & HIERARCHICAL STORAGE LOCATIONS
// ============================================================
apiRouter.get('/warehouses', (req: AuthedRequest, res) => {
  const user = req.user!;
  if (user.account_type !== 'INTERNAL') {
    res.json({ warehouses: [], locations: [], packagesInWarehouses: [], movements: [] });
    return;
  }

  let where = 'w.is_active = 1';
  const params: unknown[] = [];

  if (!isAdmin(user) && user.agency_ids.length > 0) {
    const ph = user.agency_ids.map(() => '?').join(',');
    where += ` AND w.agency_id IN (${ph})`;
    params.push(...user.agency_ids);
  }

  const warehouses = db.prepare(`
    SELECT w.*, a.name AS agency_name, a.code AS agency_code, c.name AS city_name,
      (SELECT COUNT(*) FROM packages p WHERE p.current_warehouse_id = w.id) AS stored_packages_count
    FROM warehouses w
    JOIN agencies a ON a.id = w.agency_id
    JOIN cities c ON c.id = a.city_id
    WHERE ${where}
    ORDER BY a.is_hub DESC, w.name
  `).all(...params) as { id: string }[];

  const whIds = warehouses.map(w => w.id);
  if (whIds.length === 0) {
    res.json({ warehouses: [], locations: [], packagesInWarehouses: [], movements: [] });
    return;
  }

  const whPh = whIds.map(() => '?').join(',');

  const locations = db.prepare(`
    SELECT sl.*, w.name AS warehouse_name, w.agency_id
    FROM storage_locations sl
    JOIN warehouses w ON w.id = sl.warehouse_id
    WHERE sl.is_active = 1 AND sl.warehouse_id IN (${whPh})
    ORDER BY sl.code ASC
  `).all(...whIds);

  const packagesInWarehouses = db.prepare(`
    SELECT p.id, p.tracking_number, p.description, p.weight_kg, p.logistic_status, p.current_warehouse_id, p.current_location_id,
      sl.code AS location_code, sl.name AS location_name, cat.name AS category_name
    FROM packages p
    JOIN package_categories cat ON cat.id = p.category_id
    LEFT JOIN storage_locations sl ON sl.id = p.current_location_id
    WHERE p.current_warehouse_id IN (${whPh})
    ORDER BY p.updated_at DESC
  `).all(...whIds) as Record<string, any>[];

  const movements = db.prepare(`
    SELECT sm.*, p.tracking_number,
      fl.code AS from_code, tl.code AS to_code, tw.name AS to_warehouse_name
    FROM stock_movements sm
    JOIN packages p ON p.id = sm.package_id
    LEFT JOIN storage_locations fl ON fl.id = sm.from_location_id
    LEFT JOIN storage_locations tl ON tl.id = sm.to_location_id
    LEFT JOIN warehouses tw ON tw.id = sm.to_warehouse_id
    WHERE sm.from_warehouse_id IN (${whPh}) OR sm.to_warehouse_id IN (${whPh})
    ORDER BY sm.created_at DESC
    LIMIT 25
  `).all(...whIds, ...whIds);

  res.json({
    warehouses,
    locations,
    packagesInWarehouses: packagesInWarehouses.map(p => ({ ...p, path: getLocationPath(p.current_location_id) })),
    movements,
  });
});

apiRouter.post('/warehouses/locations', requirePermission('package.store'), (req: AuthedRequest, res) => {
  const user = req.user!;
  const { warehouseId, parentId, code, name, locationType, maxCapacity, maxWeightKg, notes } = req.body || {};
  if (!warehouseId || !code || !name || !locationType) {
    res.status(400).json({ error: "Entrepôt, code, nom et type d'emplacement requis." });
    return;
  }

  const wh = db.prepare('SELECT id, agency_id FROM warehouses WHERE id = ? AND is_active = 1').get(warehouseId) as { id: string; agency_id: string } | undefined;
  if (!wh) {
    res.status(404).json({ error: 'Entrepôt introuvable.' });
    return;
  }
  if (!isAdmin(user) && user.agency_ids.length > 0 && !user.agency_ids.includes(wh.agency_id)) {
    res.status(403).json({ error: 'Vous ne pouvez configurer que les entrepôts de votre agence.' });
    return;
  }

  if (parentId) {
    const parent = db.prepare('SELECT warehouse_id FROM storage_locations WHERE id = ?').get(parentId) as { warehouse_id: string } | undefined;
    if (!parent || parent.warehouse_id !== warehouseId) {
      res.status(400).json({ error: "L'emplacement parent doit appartenir au même entrepôt." });
      return;
    }
  }

  const id = uuid();
  try {
    db.prepare(`
      INSERT INTO storage_locations (id, warehouse_id, parent_id, code, name, location_type, max_capacity, max_weight_kg, current_count, is_active, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 1, ?)
    `).run(id, warehouseId, parentId || null, String(code).trim().toUpperCase(), String(name).trim(), locationType, Math.max(1, Number(maxCapacity) || 30), Math.max(1, Number(maxWeightKg) || 500), notes || null);

    writeAuditLog({
      companyId: COMPANY_ID,
      user,
      action: 'STORAGE_LOCATION_CREATED',
      entityType: 'STORAGE_LOCATION',
      entityId: id,
      newValues: { warehouseId, code, name, locationType },
      ipAddress: req.ip,
    });
    res.status(201).json({ id });
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Impossible de créer cet emplacement (code déjà utilisé ?).' });
  }
});

apiRouter.post('/warehouses/move-package', requirePermission('package.store'), (req: AuthedRequest, res) => {
  const user = req.user!;
  const { packageId, toLocationId, notes } = req.body || {};
  if (!packageId || !toLocationId) {
    res.status(400).json({ error: 'Colis et emplacement cible requis.' });
    return;
  }

  const pkg = db.prepare('SELECT * FROM packages WHERE id = ?').get(packageId) as Record<string, any> | undefined;
  const targetLoc = db.prepare(`
    SELECT sl.*, w.agency_id FROM storage_locations sl
    JOIN warehouses w ON w.id = sl.warehouse_id
    WHERE sl.id = ? AND sl.is_active = 1
  `).get(toLocationId) as Record<string, any> | undefined;

  if (!pkg || !targetLoc) {
    res.status(404).json({ error: 'Colis ou emplacement introuvable.' });
    return;
  }

  if (!isAdmin(user) && user.agency_ids.length > 0 && !user.agency_ids.includes(targetLoc.agency_id)) {
    res.status(403).json({ error: 'Emplacement cible hors de votre agence affectée.' });
    return;
  }

  if (pkg.current_location_id === targetLoc.id) {
    res.status(400).json({ error: 'Le colis est déjà rangé à cet emplacement.' });
    return;
  }

  if (targetLoc.current_count >= targetLoc.max_capacity) {
    res.status(400).json({ error: `Capacité maximale atteinte pour l'emplacement ${targetLoc.code}.` });
    return;
  }

  const t = nowIso();
  const tx = db.transaction(() => {
    if (pkg.current_location_id) {
      db.prepare('UPDATE storage_locations SET current_count = MAX(0, current_count - 1) WHERE id = ?').run(pkg.current_location_id);
    }
    db.prepare('UPDATE storage_locations SET current_count = current_count + 1 WHERE id = ?').run(targetLoc.id);

    const movementType = pkg.current_location_id ? 'TRANSFER_INTERNAL' : 'PUTAWAY';
    const nextLogisticStatus = targetLoc.location_type === 'TRANSIT'
      ? pkg.logistic_status
      : (['RECEIVED_AT_AGENCY', 'AWAITING_STORAGE', 'ARRIVED_AT_DESTINATION', 'DELIVERY_FAILED'].includes(pkg.logistic_status) ? 'STORED' : pkg.logistic_status);

    db.prepare(`
      UPDATE packages
      SET current_agency_id = ?, current_warehouse_id = ?, current_location_id = ?, logistic_status = ?, updated_at = ?
      WHERE id = ?
    `).run(targetLoc.agency_id, targetLoc.warehouse_id, targetLoc.id, nextLogisticStatus, t, pkg.id);

    db.prepare(`
      INSERT INTO stock_movements (id, package_id, movement_type, from_warehouse_id, from_location_id, to_warehouse_id, to_location_id, performed_by, performed_by_name, notes, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(uuid(), pkg.id, movementType, pkg.current_warehouse_id, pkg.current_location_id, targetLoc.warehouse_id, targetLoc.id, user.id, `${user.first_name} ${user.last_name}`, notes || `Rangement vers ${targetLoc.code}`, t);

    const pathStr = getLocationPath(targetLoc.id);
    db.prepare(`
      INSERT INTO package_events (id, package_id, event_type, previous_status, new_status, agency_id, warehouse_id, location_id, actor_user_id, actor_name, notes, is_public, created_at)
      VALUES (?, ?, 'PUTAWAY', ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
    `).run(uuid(), pkg.id, pkg.logistic_status, nextLogisticStatus, targetLoc.agency_id, targetLoc.warehouse_id, targetLoc.id, user.id, `${user.first_name} ${user.last_name}`, `Localisé : ${pathStr}`, t);

    writeAuditLog({
      companyId: COMPANY_ID,
      user,
      action: 'PACKAGE_LOCATION_MOVED',
      entityType: 'PACKAGE',
      entityId: pkg.id,
      oldValues: { location_id: pkg.current_location_id },
      newValues: { location_id: targetLoc.id, code: targetLoc.code },
      ipAddress: req.ip,
    });
  });

  tx();
  res.json({ ok: true, path: getLocationPath(targetLoc.id) });
});

// ============================================================
// PARTNERS, MANIFESTS & INTER-AGENCY TRANSFERS
// ============================================================
apiRouter.get('/partners', (_req, res) => {
  const partners = db.prepare('SELECT * FROM partners ORDER BY name').all();
  res.json({ partners });
});

apiRouter.get('/manifests', (req: AuthedRequest, res) => {
  const user = req.user!;
  let where = '1=1';
  const params: unknown[] = [];

  if (user.account_type === 'PARTNER' && user.partner_id) {
    where = 'pm.partner_id = ?';
    params.push(user.partner_id);
  } else if (!isAdmin(user) && user.account_type === 'INTERNAL' && user.agency_ids.length > 0) {
    const ph = user.agency_ids.map(() => '?').join(',');
    where = `(pm.origin_agency_id IN (${ph}) OR pm.destination_agency_id IN (${ph}))`;
    params.push(...user.agency_ids, ...user.agency_ids);
  }

  const manifests = db.prepare(`
    SELECT pm.*, p.name AS partner_name, p.code AS partner_code, p.partner_type,
      oa.name AS origin_agency_name, da.name AS destination_agency_name,
      trf.transfer_number, trf.status AS transfer_status,
      (SELECT COUNT(*) FROM manifest_packages mp WHERE mp.manifest_id = pm.id) AS package_count
    FROM partner_manifests pm
    JOIN partners p ON p.id = pm.partner_id
    JOIN agencies oa ON oa.id = pm.origin_agency_id
    JOIN agencies da ON da.id = pm.destination_agency_id
    LEFT JOIN inter_agency_transfers trf ON trf.partner_manifest_id = pm.id
    WHERE ${where}
    ORDER BY pm.created_at DESC
  `).all(...params) as Record<string, any>[];

  const withPackages = manifests.map(m => {
    const pkgs = db.prepare(`
      SELECT pk.id, pk.tracking_number, pk.description, pk.weight_kg, pk.logistic_status, mp.condition_notes
      FROM manifest_packages mp
      JOIN packages pk ON pk.id = mp.package_id
      WHERE mp.manifest_id = ?
    `).all(m.id);
    return { ...m, packages: pkgs };
  });

  res.json({ manifests: withPackages });
});

apiRouter.post('/manifests', requirePermission('partner.manifest'), (req: AuthedRequest, res) => {
  const user = req.user!;
  const { partnerId, originAgencyId, destinationAgencyId, driverName, vehiclePlate, packageIds } = req.body || {};
  if (!partnerId || !originAgencyId || !destinationAgencyId || !Array.isArray(packageIds) || packageIds.length === 0) {
    res.status(400).json({ error: 'Partenaire, agences et au moins un colis requis.' });
    return;
  }
  if (originAgencyId === destinationAgencyId) {
    res.status(400).json({ error: "L'agence de départ et l'agence de destination doivent être différentes." });
    return;
  }
  if (!isAdmin(user) && user.agency_ids.length > 0 && !user.agency_ids.includes(originAgencyId)) {
    res.status(403).json({ error: "Vous ne pouvez émettre un bordereau qu'au départ de votre agence affectée." });
    return;
  }

  const originAg = db.prepare('SELECT code FROM agencies WHERE id = ?').get(originAgencyId) as { code: string } | undefined;
  if (!originAg) {
    res.status(400).json({ error: 'Agence origine introuvable.' });
    return;
  }

  const eligibleStatuses = new Set(['RECEIVED_AT_AGENCY', 'AWAITING_STORAGE', 'STORED', 'PREPARING_DISPATCH']);
  const uniquePkgIds = [...new Set(packageIds.map(String))];
  for (const pid of uniquePkgIds) {
    const pkg = db.prepare('SELECT tracking_number, logistic_status FROM packages WHERE id = ?').get(pid) as { tracking_number: string; logistic_status: string } | undefined;
    if (!pkg || !eligibleStatuses.has(pkg.logistic_status)) {
      res.status(400).json({
        error: `Le colis ${pkg?.tracking_number || pid} n'est pas dans un statut prêt pour remise transporteur.`,
      });
      return;
    }
  }

  const t = nowIso();
  const manifestId = uuid();
  let manifestNumber = '';
  let transferNumber = '';

  const tx = db.transaction(() => {
    manifestNumber = nextSequence('BRD', originAg.code);
    transferNumber = nextSequence('TRF', originAg.code);

    db.prepare(`
      INSERT INTO partner_manifests (id, company_id, manifest_number, partner_id, origin_agency_id, destination_agency_id, status, driver_name, vehicle_plate, dispatched_at, created_by, created_at)
      VALUES (?, ?, ?, ?, ?, ?, 'DISPATCHED', ?, ?, ?, ?, ?)
    `).run(manifestId, COMPANY_ID, manifestNumber, partnerId, originAgencyId, destinationAgencyId, driverName || null, vehiclePlate || null, t, user.id, t);

    db.prepare(`
      INSERT INTO inter_agency_transfers (id, company_id, transfer_number, from_agency_id, to_agency_id, partner_manifest_id, status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, 'PREPARING', ?)
    `).run(uuid(), COMPANY_ID, transferNumber, originAgencyId, destinationAgencyId, manifestId, t);

    const partner = db.prepare('SELECT name FROM partners WHERE id = ?').get(partnerId) as { name: string };

    for (const pid of uniquePkgIds) {
      const pkg = db.prepare('SELECT * FROM packages WHERE id = ?').get(pid) as Record<string, any> | undefined;
      if (!pkg) continue;

      db.prepare(`INSERT INTO manifest_packages (manifest_id, package_id, handed_over_at, condition_notes) VALUES (?, ?, ?, ?)`)
        .run(manifestId, pid, t, 'Contrôlé et scellé au départ');

      if (pkg.current_location_id) {
        db.prepare('UPDATE storage_locations SET current_count = MAX(0, current_count - 1) WHERE id = ?').run(pkg.current_location_id);
        db.prepare(`
          INSERT INTO stock_movements (id, package_id, movement_type, from_warehouse_id, from_location_id, performed_by, performed_by_name, notes, created_at)
          VALUES (?, ?, 'OUTBOUND_DISPATCH', ?, ?, ?, ?, ?, ?)
        `).run(uuid(), pid, pkg.current_warehouse_id, pkg.current_location_id, user.id, `${user.first_name} ${user.last_name}`, `Sortie sur bordereau ${manifestNumber}`, t);
      }

      db.prepare(`UPDATE packages SET logistic_status = 'HANDED_TO_PARTNER', current_warehouse_id = NULL, current_location_id = NULL, updated_at = ? WHERE id = ?`)
        .run(t, pid);

      db.prepare(`
        INSERT INTO package_events (id, package_id, event_type, previous_status, new_status, agency_id, actor_user_id, actor_name, notes, is_public, created_at)
        VALUES (?, ?, 'HANDOVER', ?, 'HANDED_TO_PARTNER', ?, ?, ?, ?, 1, ?)
      `).run(uuid(), pid, pkg.logistic_status, originAgencyId, user.id, `${user.first_name} ${user.last_name}`, `Remis à ${partner.name} (${manifestNumber})`, t);
    }

    writeAuditLog({
      companyId: COMPANY_ID,
      user,
      action: 'MANIFEST_CREATED',
      entityType: 'MANIFEST',
      entityId: manifestId,
      newValues: { manifestNumber, transferNumber, packageCount: uniquePkgIds.length },
      ipAddress: req.ip,
    });
  });

  tx();
  res.status(201).json({ manifestId, manifestNumber, transferNumber });
});

apiRouter.post('/manifests/:id/action', requirePermission('partner.manifest'), (req: AuthedRequest, res) => {
  const user = req.user!;
  const { action } = req.body || {};
  const manifest = db.prepare('SELECT * FROM partner_manifests WHERE id = ?').get(req.params.id) as Record<string, any> | undefined;
  if (!manifest) {
    res.status(404).json({ error: 'Bordereau introuvable.' });
    return;
  }
  if (user.account_type === 'PARTNER' && user.partner_id !== manifest.partner_id) {
    res.status(403).json({ error: 'Accès interdit : ce bordereau appartient à un autre transporteur.' });
    return;
  }

  if (action === 'START_TRANSIT' && manifest.status !== 'DISPATCHED') {
    res.status(400).json({ error: 'Ce bordereau est déjà en transit ou clôturé.' });
    return;
  }
  if (action === 'MARK_ARRIVED' && !['DISPATCHED', 'IN_TRANSIT'].includes(manifest.status)) {
    res.status(400).json({ error: 'Ce bordereau a déjà été réceptionné à destination.' });
    return;
  }
  if (action !== 'START_TRANSIT' && action !== 'MARK_ARRIVED') {
    res.status(400).json({ error: 'Action bordereau non reconnue.' });
    return;
  }

  const t = nowIso();
  const tx = db.transaction(() => {
    const pkgLinks = db.prepare('SELECT package_id FROM manifest_packages WHERE manifest_id = ?').all(manifest.id) as { package_id: string }[];

    if (action === 'START_TRANSIT') {
      db.prepare(`UPDATE partner_manifests SET status = 'IN_TRANSIT' WHERE id = ?`).run(manifest.id);
      db.prepare(`UPDATE inter_agency_transfers SET status = 'IN_TRANSIT' WHERE partner_manifest_id = ?`).run(manifest.id);
      for (const { package_id } of pkgLinks) {
        const pkg = db.prepare('SELECT logistic_status FROM packages WHERE id = ?').get(package_id) as { logistic_status: string };
        db.prepare(`UPDATE packages SET logistic_status = 'IN_TRANSIT', updated_at = ? WHERE id = ?`).run(t, package_id);
        db.prepare(`INSERT INTO package_events (id, package_id, event_type, previous_status, new_status, agency_id, actor_user_id, actor_name, notes, is_public, created_at)
          VALUES (?, ?, 'IN_TRANSIT', ?, 'IN_TRANSIT', ?, ?, ?, ?, 1, ?)`).run(
          uuid(), package_id, pkg.logistic_status, manifest.origin_agency_id, user.id, `${user.first_name} ${user.last_name}`, `En transit (${manifest.manifest_number})`, t
        );
      }
    } else if (action === 'MARK_ARRIVED') {
      db.prepare(`UPDATE partner_manifests SET status = 'RECEIVED', received_at = ? WHERE id = ?`).run(t, manifest.id);
      db.prepare(`UPDATE inter_agency_transfers SET status = 'ARRIVED' WHERE partner_manifest_id = ?`).run(manifest.id);
      const destWh = db.prepare('SELECT id FROM warehouses WHERE agency_id = ? AND is_active = 1 LIMIT 1').get(manifest.destination_agency_id) as { id: string } | undefined;
      const destTransit = destWh
        ? (db.prepare(`SELECT id FROM storage_locations WHERE warehouse_id = ? AND location_type = 'TRANSIT' AND is_active = 1 LIMIT 1`).get(destWh.id) as { id: string } | undefined)
        : undefined;

      for (const { package_id } of pkgLinks) {
        const pkg = db.prepare('SELECT logistic_status FROM packages WHERE id = ?').get(package_id) as { logistic_status: string };
        db.prepare(`UPDATE manifest_packages SET received_at = ? WHERE manifest_id = ? AND package_id = ?`).run(t, manifest.id, package_id);
        db.prepare(`UPDATE packages SET logistic_status = 'ARRIVED_AT_DESTINATION', current_agency_id = ?, current_warehouse_id = ?, current_location_id = ?, updated_at = ? WHERE id = ?`)
          .run(manifest.destination_agency_id, destWh?.id || null, destTransit?.id || null, t, package_id);
        if (destTransit) {
          db.prepare('UPDATE storage_locations SET current_count = current_count + 1 WHERE id = ?').run(destTransit.id);
          db.prepare(`
            INSERT INTO stock_movements (id, package_id, movement_type, to_warehouse_id, to_location_id, performed_by, performed_by_name, notes, created_at)
            VALUES (?, ?, 'DESTINATION_RECEIPT', ?, ?, ?, ?, ?, ?)
          `).run(uuid(), package_id, destWh?.id || null, destTransit.id, user.id, `${user.first_name} ${user.last_name}`, `Arrivée sur bordereau ${manifest.manifest_number}`, t);
        }
        db.prepare(`INSERT INTO package_events (id, package_id, event_type, previous_status, new_status, agency_id, warehouse_id, location_id, actor_user_id, actor_name, notes, is_public, created_at)
          VALUES (?, ?, 'ARRIVED', ?, 'ARRIVED_AT_DESTINATION', ?, ?, ?, ?, ?, ?, 1, ?)`).run(
          uuid(), package_id, pkg.logistic_status, manifest.destination_agency_id, destWh?.id || null, destTransit?.id || null,
          user.id, `${user.first_name} ${user.last_name}`, `Réceptionné à l'agence de destination (${manifest.manifest_number})`, t
        );
      }
    }
  });

  tx();
  res.json({ ok: true });
});

// ============================================================
// DELIVERIES, ATTEMPTS & OTP PROOF OF DELIVERY
// ============================================================
apiRouter.get('/deliveries', (req: AuthedRequest, res) => {
  const user = req.user!;
  if (user.account_type === 'PARTNER') {
    res.json({ deliveries: [], readyPackages: [], notifications: [] });
    return;
  }

  let where = '1=1';
  const params: unknown[] = [];

  if (user.account_type === 'CUSTOMER' && user.customer_id) {
    where = 's.sender_customer_id = ?';
    params.push(user.customer_id);
  } else if (!isAdmin(user) && user.agency_ids.length > 0) {
    const ph = user.agency_ids.map(() => '?').join(',');
    where = `d.agency_id IN (${ph})`;
    params.push(...user.agency_ids);
  }

  const deliveries = db.prepare(`
    SELECT d.*, p.tracking_number, p.description, p.weight_kg, p.logistic_status, p.financial_status,
      s.tracking_number AS shipment_tracking, s.payment_timing, a.name AS agency_name,
      (SELECT COUNT(*) FROM delivery_attempts da WHERE da.delivery_id = d.id) AS attempts_count,
      (SELECT COUNT(*) FROM delivery_otps otp WHERE otp.delivery_id = d.id AND otp.is_used = 0) AS has_active_otp
    FROM deliveries d
    JOIN packages p ON p.id = d.package_id
    JOIN shipments s ON s.id = p.shipment_id
    JOIN agencies a ON a.id = d.agency_id
    WHERE ${where}
    ORDER BY d.is_active DESC, d.created_at DESC
  `).all(...params);

  let readyPackages: unknown[] = [];
  if (user.account_type === 'INTERNAL') {
    let readyWhere = `p.logistic_status IN ('ARRIVED_AT_DESTINATION', 'STORED', 'DELIVERY_FAILED')
      AND p.id NOT IN (SELECT package_id FROM deliveries WHERE is_active = 1)`;
    const readyParams: unknown[] = [];
    if (!isAdmin(user) && user.agency_ids.length > 0) {
      const ph = user.agency_ids.map(() => '?').join(',');
      readyWhere += ` AND (s.destination_agency_id IN (${ph}) OR p.current_agency_id IN (${ph}))`;
      readyParams.push(...user.agency_ids, ...user.agency_ids);
    }
    readyPackages = db.prepare(`
      SELECT p.id, p.tracking_number, p.description, p.logistic_status, s.delivery_mode,
        s.recipient_name, s.recipient_phone, s.destination_agency_id, a.name AS destination_agency_name
      FROM packages p
      JOIN shipments s ON s.id = p.shipment_id
      JOIN agencies a ON a.id = s.destination_agency_id
      WHERE ${readyWhere}
      ORDER BY p.updated_at DESC
    `).all(...readyParams);
  }

  let notifWhere = '1=1';
  const notifParams: unknown[] = [];
  if (user.account_type === 'CUSTOMER' && user.customer_id) {
    notifWhere = 's.sender_customer_id = ?';
    notifParams.push(user.customer_id);
  } else if (!isAdmin(user) && user.agency_ids.length > 0) {
    const ph = user.agency_ids.map(() => '?').join(',');
    notifWhere = `(s.destination_agency_id IN (${ph}) OR p.current_agency_id IN (${ph}))`;
    notifParams.push(...user.agency_ids, ...user.agency_ids);
  }

  const notifications = db.prepare(`
    SELECT n.*, p.tracking_number
    FROM notifications n
    LEFT JOIN packages p ON p.id = n.package_id
    LEFT JOIN shipments s ON s.id = p.shipment_id
    WHERE ${notifWhere}
    ORDER BY n.created_at DESC LIMIT 20
  `).all(...notifParams);

  res.json({
    deliveries,
    readyPackages,
    notifications,
    smsGatewayConfigured: Boolean(process.env.SMS_WEBHOOK_URL?.trim()),
  });
});

function dispatchSmsOtpNotification(params: {
  recipient: string;
  subject: string;
  externalBody: string;
  localBody: string;
  packageId: string;
  createdAt: string;
}): void {
  const webhookUrl = process.env.SMS_WEBHOOK_URL?.trim();
  const notifId = uuid();
  const storedBody = webhookUrl ? params.externalBody : params.localBody;

  db.prepare(`
    INSERT INTO notifications (id, company_id, channel, recipient, subject, message_body, package_id, status, created_at)
    VALUES (?, ?, 'SMS', ?, ?, ?, ?, 'SENT', ?)
  `).run(notifId, COMPANY_ID, params.recipient, params.subject, storedBody, params.packageId, params.createdAt);

  if (webhookUrl) {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    const token = process.env.SMS_WEBHOOK_TOKEN?.trim();
    if (token) headers.Authorization = `Bearer ${token}`;

    fetch(webhookUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        to: params.recipient,
        subject: params.subject,
        message: params.localBody,
        packageId: params.packageId,
      }),
    }).catch(err => {
      console.error('[SMS_WEBHOOK] Échec de transmission:', err?.message || err);
    });
  }
}

apiRouter.post('/deliveries/:packageId/assign', requirePermission('delivery.otp'), (req: AuthedRequest, res) => {
  const user = req.user!;
  const { courierName, courierPhone } = req.body || {};
  const pkg = db.prepare(`
    SELECT p.*, s.delivery_mode, s.recipient_name, s.recipient_phone, s.destination_agency_id
    FROM packages p JOIN shipments s ON s.id = p.shipment_id
    WHERE p.id = ?
  `).get(req.params.packageId) as Record<string, any> | undefined;

  if (!pkg) {
    res.status(404).json({ error: 'Colis introuvable.' });
    return;
  }

  if (!['ARRIVED_AT_DESTINATION', 'STORED', 'DELIVERY_FAILED', 'RECEIVED_AT_AGENCY'].includes(pkg.logistic_status)) {
    res.status(400).json({ error: 'Ce colis ne peut pas être mis en livraison dans son statut actuel.' });
    return;
  }

  if (!isAdmin(user) && user.agency_ids.length > 0 && !user.agency_ids.includes(pkg.destination_agency_id)) {
    res.status(403).json({ error: "Ce colis relève d'une autre agence de destination." });
    return;
  }

  const t = nowIso();
  const deliveryId = uuid();
  const otpCode = generateOtpCode();

  const tx = db.transaction(() => {
    db.prepare('UPDATE deliveries SET is_active = 0 WHERE package_id = ? AND is_active = 1').run(pkg.id);

    db.prepare(`
      INSERT INTO deliveries (id, package_id, delivery_mode, agency_id, courier_name, courier_phone, recipient_name, recipient_phone, status, is_active, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'IN_PROGRESS', 1, ?)
    `).run(
      deliveryId, pkg.id, pkg.delivery_mode, pkg.destination_agency_id,
      courierName || (pkg.delivery_mode === 'AGENCY_PICKUP' ? 'Guichet Retrait Agence' : 'Livreur Interne'),
      courierPhone || '+225 07 00 00 99', pkg.recipient_name, pkg.recipient_phone, t
    );

    if (pkg.current_location_id) {
      db.prepare('UPDATE storage_locations SET current_count = MAX(0, current_count - 1) WHERE id = ?').run(pkg.current_location_id);
      db.prepare(`
        INSERT INTO stock_movements (id, package_id, movement_type, from_warehouse_id, from_location_id, performed_by, performed_by_name, notes, created_at)
        VALUES (?, ?, 'PICKUP_RELEASE', ?, ?, ?, ?, 'Sortie pour livraison / retrait client', ?)
      `).run(uuid(), pkg.id, pkg.current_warehouse_id, pkg.current_location_id, user.id, `${user.first_name} ${user.last_name}`, t);
    }

    db.prepare(`
      UPDATE packages SET logistic_status = 'OUT_FOR_DELIVERY', delivery_status = 'IN_DELIVERY', current_warehouse_id = NULL, current_location_id = NULL, updated_at = ?
      WHERE id = ?
    `).run(t, pkg.id);

    db.prepare(`
      INSERT INTO delivery_otps (id, delivery_id, package_id, otp_hash, expires_at, attempts_count, is_used, created_at)
      VALUES (?, ?, ?, ?, ?, 0, 0, ?)
    `).run(uuid(), deliveryId, pkg.id, hashOtp(pkg.id, otpCode), new Date(Date.now() + 3600000 * 4).toISOString(), t);

    dispatchSmsOtpNotification({
      recipient: pkg.recipient_phone,
      subject: `Code OTP Livraison ${pkg.tracking_number}`,
      externalBody: `Code OTP transmis par passerelle SMS au ${pkg.recipient_phone} pour le colis ${pkg.tracking_number}.`,
      localBody: `IvoireFret : Votre colis ${pkg.tracking_number} est prêt. Communiquez le code OTP ${otpCode} pour confirmer la remise.`,
      packageId: pkg.id,
      createdAt: t,
    });

    db.prepare(`
      INSERT INTO package_events (id, package_id, event_type, previous_status, new_status, agency_id, actor_user_id, actor_name, notes, is_public, created_at)
      VALUES (?, ?, 'DELIVERY_START', ?, 'OUT_FOR_DELIVERY', ?, ?, ?, ?, 1, ?)
    `).run(uuid(), pkg.id, pkg.logistic_status, pkg.destination_agency_id, user.id, `${user.first_name} ${user.last_name}`, `Livraison lancée · OTP envoyé par SMS au ${pkg.recipient_phone}`, t);

    writeAuditLog({
      companyId: COMPANY_ID,
      user,
      action: 'DELIVERY_ASSIGNED_OTP_GENERATED',
      entityType: 'DELIVERY',
      entityId: deliveryId,
      newValues: { packageTracking: pkg.tracking_number, recipient: pkg.recipient_phone },
      ipAddress: req.ip,
    });
  });

  tx();
  res.status(201).json({ deliveryId, ok: true });
});

apiRouter.post('/deliveries/:id/generate-otp', requirePermission('delivery.otp'), (req: AuthedRequest, res) => {
  const user = req.user!;
  const del = db.prepare(`
    SELECT d.*, p.tracking_number FROM deliveries d JOIN packages p ON p.id = d.package_id WHERE d.id = ?
  `).get(req.params.id) as Record<string, any> | undefined;
  if (!del || !del.is_active) {
    res.status(404).json({ error: 'Livraison active introuvable.' });
    return;
  }

  const t = nowIso();
  const otpCode = generateOtpCode();
  const tx = db.transaction(() => {
    db.prepare('UPDATE delivery_otps SET is_used = 1 WHERE delivery_id = ? AND is_used = 0').run(del.id);
    db.prepare(`
      INSERT INTO delivery_otps (id, delivery_id, package_id, otp_hash, expires_at, attempts_count, is_used, created_at)
      VALUES (?, ?, ?, ?, ?, 0, 0, ?)
    `).run(uuid(), del.id, del.package_id, hashOtp(del.package_id, otpCode), new Date(Date.now() + 3600000 * 4).toISOString(), t);

    dispatchSmsOtpNotification({
      recipient: del.recipient_phone,
      subject: `Nouveau Code OTP ${del.tracking_number}`,
      externalBody: `Nouveau code OTP transmis par passerelle SMS au ${del.recipient_phone} pour le colis ${del.tracking_number}.`,
      localBody: `IvoireFret : Nouveau code OTP ${otpCode} généré pour la remise du colis ${del.tracking_number}.`,
      packageId: del.package_id,
      createdAt: t,
    });

    writeAuditLog({
      companyId: COMPANY_ID,
      user,
      action: 'OTP_REGENERATED',
      entityType: 'DELIVERY',
      entityId: del.id,
      ipAddress: req.ip,
    });
  });
  tx();
  res.json({ ok: true });
});

apiRouter.post('/deliveries/:id/attempt', requirePermission('delivery.otp'), (req: AuthedRequest, res) => {
  const user = req.user!;
  const { outcome, notes } = req.body || {};
  const del = db.prepare('SELECT * FROM deliveries WHERE id = ?').get(req.params.id) as Record<string, any> | undefined;
  if (!del) {
    res.status(404).json({ error: 'Livraison introuvable.' });
    return;
  }

  const t = nowIso();
  const tx = db.transaction(() => {
    const cnt = (db.prepare('SELECT COUNT(*) AS c FROM delivery_attempts WHERE delivery_id = ?').get(del.id) as { c: number }).c;
    db.prepare(`INSERT INTO delivery_attempts (id, delivery_id, attempt_number, outcome, notes, attempted_at, recorded_by) VALUES (?, ?, ?, ?, ?, ?, ?)`)
      .run(uuid(), del.id, cnt + 1, outcome || 'ABSENT', notes || 'Destinataire absent', t, user.id);

    db.prepare(`UPDATE deliveries SET status = 'FAILED' WHERE id = ?`).run(del.id);
    db.prepare(`UPDATE packages SET logistic_status = 'DELIVERY_FAILED', delivery_status = 'FAILED_ATTEMPT', updated_at = ? WHERE id = ?`)
      .run(t, del.package_id);
    db.prepare(`INSERT INTO package_events (id, package_id, event_type, previous_status, new_status, agency_id, actor_user_id, actor_name, notes, is_public, created_at)
      VALUES (?, ?, 'DELIVERY_FAILED', 'OUT_FOR_DELIVERY', 'DELIVERY_FAILED', ?, ?, ?, ?, 1, ?)`).run(
      uuid(), del.package_id, del.agency_id, user.id, `${user.first_name} ${user.last_name}`, `Tentative échouée (${outcome || 'ABSENT'}) : ${notes || ''}`, t
    );
  });
  tx();
  res.json({ ok: true });
});

apiRouter.post('/deliveries/:id/verify-otp', requirePermission('delivery.otp'), (req: AuthedRequest, res) => {
  const user = req.user!;
  const { otpCode } = req.body || {};
  if (!otpCode) {
    res.status(400).json({ error: 'Le code OTP est requis.' });
    return;
  }

  const del = db.prepare('SELECT * FROM deliveries WHERE id = ?').get(req.params.id) as Record<string, any> | undefined;
  if (!del || !del.is_active) {
    res.status(404).json({ error: 'Livraison active introuvable.' });
    return;
  }

  const otpRecord = db.prepare(`
    SELECT * FROM delivery_otps WHERE delivery_id = ? AND is_used = 0 ORDER BY created_at DESC LIMIT 1
  `).get(del.id) as Record<string, any> | undefined;

  if (!otpRecord) {
    res.status(400).json({ error: 'Aucun code OTP actif. Veuillez générer un nouveau code.' });
    return;
  }

  if (new Date(otpRecord.expires_at).getTime() < Date.now()) {
    res.status(400).json({ error: 'Code OTP expiré. Générez un nouveau code.' });
    return;
  }

  if (otpRecord.attempts_count >= 5) {
    res.status(400).json({ error: 'Nombre maximal de tentatives OTP atteint. Générez un nouveau code.' });
    return;
  }

  const expectedHash = hashOtp(del.package_id, String(otpCode));
  if (expectedHash !== otpRecord.otp_hash) {
    db.prepare('UPDATE delivery_otps SET attempts_count = attempts_count + 1 WHERE id = ?').run(otpRecord.id);
    res.status(400).json({ error: 'Code OTP incorrect. Vérifiez le code communiqué par le destinataire.' });
    return;
  }

  const t = nowIso();
  const tx = db.transaction(() => {
    db.prepare('UPDATE delivery_otps SET is_used = 1, verified_at = ? WHERE id = ?').run(t, otpRecord.id);
    db.prepare(`UPDATE deliveries SET status = 'DELIVERED', is_active = 0, delivered_at = ? WHERE id = ?`).run(t, del.id);

    const cnt = (db.prepare('SELECT COUNT(*) AS c FROM delivery_attempts WHERE delivery_id = ?').get(del.id) as { c: number }).c;
    db.prepare(`INSERT INTO delivery_attempts (id, delivery_id, attempt_number, outcome, notes, attempted_at, recorded_by) VALUES (?, ?, ?, 'SUCCESS', 'Preuve OTP validée', ?, ?)`)
      .run(uuid(), del.id, cnt + 1, t, user.id);

    db.prepare(`UPDATE packages SET logistic_status = 'DELIVERED', delivery_status = 'DELIVERED', updated_at = ? WHERE id = ?`)
      .run(t, del.package_id);

    // Check if all packages in shipment are delivered -> mark shipment COMPLETED
    const pkg = db.prepare('SELECT shipment_id, logistic_status FROM packages WHERE id = ?').get(del.package_id) as { shipment_id: string; logistic_status: string };
    const remaining = (db.prepare(`SELECT COUNT(*) AS c FROM packages WHERE shipment_id = ? AND logistic_status != 'DELIVERED'`).get(pkg.shipment_id) as { c: number }).c;
    if (remaining === 0) {
      db.prepare(`UPDATE shipments SET status = 'COMPLETED' WHERE id = ?`).run(pkg.shipment_id);
    }

    db.prepare(`
      INSERT INTO package_events (id, package_id, event_type, previous_status, new_status, agency_id, actor_user_id, actor_name, notes, is_public, created_at)
      VALUES (?, ?, 'DELIVERED', 'OUT_FOR_DELIVERY', 'DELIVERED', ?, ?, ?, 'Colis livré — Preuve OTP vérifiée avec succès', 1, ?)
    `).run(uuid(), del.package_id, del.agency_id, user.id, `${user.first_name} ${user.last_name}`, t);

    writeAuditLog({
      companyId: COMPANY_ID,
      user,
      action: 'DELIVERY_OTP_VERIFIED',
      entityType: 'DELIVERY',
      entityId: del.id,
      newValues: { package_id: del.package_id, verified_at: t },
      ipAddress: req.ip,
    });
  });

  tx();
  res.json({ ok: true });
});

// ============================================================
// PRICING RULES, INVOICES & PAYMENTS
// ============================================================
apiRouter.get('/pricing-rules', (_req, res) => {
  const rules = db.prepare(`
    SELECT pr.*, oc.name AS origin_city_name, dc.name AS destination_city_name,
      st.name AS service_name, pc.name AS category_name
    FROM pricing_rules pr
    JOIN cities oc ON oc.id = pr.origin_city_id
    JOIN cities dc ON dc.id = pr.destination_city_id
    JOIN service_types st ON st.id = pr.service_type_id
    LEFT JOIN package_categories pc ON pc.id = pr.category_id
    ORDER BY oc.name, dc.name
  `).all();
  res.json({ rules });
});

apiRouter.post('/pricing-rules', requirePermission('admin.manage'), (req: AuthedRequest, res) => {
  const user = req.user!;
  const body = req.body || {};
  if (!body.name || !body.originCityId || !body.destinationCityId || !body.serviceTypeId) {
    res.status(400).json({ error: 'Nom, villes et service requis.' });
    return;
  }
  const id = uuid();
  db.prepare(`
    INSERT INTO pricing_rules (id, company_id, name, origin_city_id, destination_city_id, service_type_id, category_id, base_price_xof, price_per_kg_xof, min_weight_kg, max_weight_kg, insurance_rate_percent, insurance_min_fee_xof, insurance_max_coverage_xof, is_active, valid_from)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
  `).run(
    id, COMPANY_ID, body.name, body.originCityId, body.destinationCityId, body.serviceTypeId,
    body.categoryId || null, Number(body.basePriceXof) || 2500, Number(body.pricePerKgXof) || 400,
    Number(body.minWeightKg) || 0, Number(body.maxWeightKg) || 200, Number(body.insuranceRatePercent) || 1.5,
    Number(body.insuranceMinFeeXof) || 500, Number(body.insuranceMaxCoverageXof) || 5000000, nowIso()
  );

  writeAuditLog({
    companyId: COMPANY_ID,
    user,
    action: 'PRICING_RULE_CREATED',
    entityType: 'PRICING_RULE',
    entityId: id,
    newValues: body,
    ipAddress: req.ip,
  });
  res.status(201).json({ id });
});

apiRouter.get('/invoices', (req: AuthedRequest, res) => {
  const user = req.user!;
  if (user.account_type === 'PARTNER') {
    res.json({ invoices: [], payments: [] });
    return;
  }

  let where = '1=1';
  const params: unknown[] = [];

  if (user.account_type === 'CUSTOMER' && user.customer_id) {
    where = 'i.customer_id = ?';
    params.push(user.customer_id);
  } else if (!isAdmin(user) && user.agency_ids.length > 0) {
    const ph = user.agency_ids.map(() => '?').join(',');
    where = `(s.origin_agency_id IN (${ph}) OR s.destination_agency_id IN (${ph}))`;
    params.push(...user.agency_ids, ...user.agency_ids);
  }

  const invoices = db.prepare(`
    SELECT i.*, c.full_name AS customer_name, c.reference AS customer_ref,
      s.tracking_number AS shipment_tracking
    FROM invoices i
    JOIN customers c ON c.id = i.customer_id
    JOIN shipments s ON s.id = i.shipment_id
    WHERE ${where}
    ORDER BY i.issued_at DESC
  `).all(...params);

  const payments = db.prepare(`
    SELECT pay.*, i.invoice_number, c.full_name AS customer_name
    FROM payments pay
    JOIN invoices i ON i.id = pay.invoice_id
    JOIN shipments s ON s.id = i.shipment_id
    JOIN customers c ON c.id = pay.customer_id
    WHERE ${where}
    ORDER BY pay.paid_at DESC
    LIMIT 30
  `).all(...params);

  res.json({ invoices, payments });
});

apiRouter.post('/invoices/:id/payments', requirePermission('payment.collect'), (req: AuthedRequest, res) => {
  const user = req.user!;
  const { amountXof, method, provider, notes } = req.body || {};
  const amount = Math.round(Number(amountXof));
  if (!Number.isFinite(amount) || amount <= 0) {
    res.status(400).json({ error: 'Montant invalide.' });
    return;
  }

  const inv = db.prepare('SELECT * FROM invoices WHERE id = ?').get(req.params.id) as Record<string, any> | undefined;
  if (!inv) {
    res.status(404).json({ error: 'Facture introuvable.' });
    return;
  }

  const remaining = Math.max(0, Math.round(inv.total_xof - inv.paid_xof));
  if (amount > remaining) {
    res.status(400).json({ error: `Le montant dépasse le solde restant (${remaining} XOF).` });
    return;
  }

  const t = nowIso();
  const payId = uuid();
  let payRef = '';

  const tx = db.transaction(() => {
    payRef = nextSequence('PAY');
    db.prepare(`
      INSERT INTO payments (id, company_id, invoice_id, customer_id, payment_reference, method, provider, amount_xof, status, confirmed_by, notes, paid_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'CONFIRMED', ?, ?, ?)
    `).run(payId, COMPANY_ID, inv.id, inv.customer_id, payRef, method || 'CASH', provider || 'CASH', amount, user.id, notes || null, t);

    const newPaid = inv.paid_xof + amount;
    const newInvStatus = newPaid >= inv.total_xof ? 'PAID' : 'PARTIALLY_PAID';
    const newPkgFinStatus = newPaid >= inv.total_xof ? 'PAID' : 'PARTIAL';

    db.prepare('UPDATE invoices SET paid_xof = ?, status = ? WHERE id = ?').run(newPaid, newInvStatus, inv.id);
    db.prepare('UPDATE packages SET financial_status = ?, updated_at = ? WHERE shipment_id = ?').run(newPkgFinStatus, t, inv.shipment_id);

    writeAuditLog({
      companyId: COMPANY_ID,
      user,
      action: 'PAYMENT_COLLECTED',
      entityType: 'INVOICE',
      entityId: inv.id,
      oldValues: { paid_xof: inv.paid_xof, status: inv.status },
      newValues: { paid_xof: newPaid, status: newInvStatus, amountXof: amount, method },
      ipAddress: req.ip,
    });
  });

  tx();
  res.status(201).json({ payId, payRef });
});

// ============================================================
// CUSTOMERS, CLAIMS & ADMIN CONFIGURATION
// ============================================================
apiRouter.get('/customers', (req: AuthedRequest, res) => {
  const user = req.user!;
  if (user.account_type === 'PARTNER') {
    res.json({ customers: [] });
    return;
  }
  let where = '1=1';
  const params: unknown[] = [];
  if (user.account_type === 'CUSTOMER' && user.customer_id) {
    where = 'c.id = ?';
    params.push(user.customer_id);
  }
  const customers = db.prepare(`
    SELECT c.*, ct.name AS city_name,
      (SELECT COUNT(*) FROM shipments s WHERE s.sender_customer_id = c.id) AS shipments_count
    FROM customers c
    LEFT JOIN cities ct ON ct.id = c.city_id
    WHERE ${where}
    ORDER BY c.created_at DESC
  `).all(...params);
  res.json({ customers });
});

apiRouter.post('/customers', requirePermission('shipment.create'), (req: AuthedRequest, res) => {
  const user = req.user!;
  const body = req.body || {};
  if (!body.fullName || !body.phone || !body.address) {
    res.status(400).json({ error: 'Nom complet, téléphone et adresse requis.' });
    return;
  }

  const id = uuid();
  let ref = '';
  const tx = db.transaction(() => {
    ref = nextSequence('CLI');
    db.prepare(`
      INSERT INTO customers (id, company_id, reference, customer_type, full_name, company_name, tax_id, phone, email, city_id, address, payment_terms, credit_limit_xof, is_active, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
    `).run(
      id, COMPANY_ID, ref, body.customerType || 'INDIVIDUAL', String(body.fullName).trim(), body.companyName || null,
      body.taxId || null, String(body.phone).trim(), body.email || null, body.cityId || 'city-abj', String(body.address).trim(),
      body.paymentTerms || 'PREPAID', Number(body.creditLimitXof) || 0, nowIso()
    );
    writeAuditLog({
      companyId: COMPANY_ID,
      user,
      action: 'CUSTOMER_CREATED',
      entityType: 'CUSTOMER',
      entityId: id,
      newValues: { reference: ref, fullName: body.fullName },
      ipAddress: req.ip,
    });
  });
  tx();
  res.status(201).json({ id, reference: ref });
});

apiRouter.get('/claims', (req: AuthedRequest, res) => {
  const user = req.user!;
  if (user.account_type === 'PARTNER') {
    res.json({ claims: [] });
    return;
  }
  let where = '1=1';
  const params: unknown[] = [];
  if (user.account_type === 'CUSTOMER' && user.customer_id) {
    where = 'cl.customer_id = ?';
    params.push(user.customer_id);
  }

  const claims = db.prepare(`
    SELECT cl.*, p.tracking_number, c.full_name AS customer_name
    FROM claims cl
    JOIN packages p ON p.id = cl.package_id
    LEFT JOIN customers c ON c.id = cl.customer_id
    WHERE ${where}
    ORDER BY cl.created_at DESC
  `).all(...params);
  res.json({ claims });
});

apiRouter.post('/claims', (req: AuthedRequest, res) => {
  const user = req.user!;
  if (user.account_type === 'PARTNER') {
    res.status(403).json({ error: 'Accès non autorisé pour un compte partenaire.' });
    return;
  }
  const { packageId, claimType, description } = req.body || {};
  if (!packageId || !description || !String(description).trim()) {
    res.status(400).json({ error: 'Colis et description requis.' });
    return;
  }

  const pkg = db.prepare(`
    SELECT p.id, s.sender_customer_id FROM packages p JOIN shipments s ON s.id = p.shipment_id WHERE p.id = ?
  `).get(packageId) as { id: string; sender_customer_id: string } | undefined;

  if (!pkg) {
    res.status(404).json({ error: 'Colis introuvable.' });
    return;
  }

  if (user.account_type === 'CUSTOMER' && user.customer_id && pkg.sender_customer_id !== user.customer_id) {
    res.status(403).json({ error: 'Vous ne pouvez ouvrir une réclamation que pour vos propres colis.' });
    return;
  }

  const id = uuid();
  let claimNumber = '';
  const tx = db.transaction(() => {
    claimNumber = nextSequence('REC');
    db.prepare(`
      INSERT INTO claims (id, company_id, claim_number, package_id, customer_id, claim_type, description, status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'OPEN', ?)
    `).run(id, COMPANY_ID, claimNumber, pkg.id, pkg.sender_customer_id, claimType || 'OTHER', String(description).trim(), nowIso());

    writeAuditLog({
      companyId: COMPANY_ID,
      user,
      action: 'CLAIM_OPENED',
      entityType: 'CLAIM',
      entityId: id,
      newValues: { claimNumber, packageId },
      ipAddress: req.ip,
    });
  });
  tx();
  res.status(201).json({ id, claimNumber });
});

apiRouter.patch('/claims/:id', requirePermission('shipment.create'), (req: AuthedRequest, res) => {
  const user = req.user!;
  const { status, resolutionNotes } = req.body || {};
  if (!['OPEN', 'INVESTIGATING', 'RESOLVED', 'REJECTED'].includes(status)) {
    res.status(400).json({ error: 'Statut de réclamation invalide.' });
    return;
  }
  const existing = db.prepare('SELECT id FROM claims WHERE id = ?').get(req.params.id);
  if (!existing) {
    res.status(404).json({ error: 'Réclamation introuvable.' });
    return;
  }
  const resolvedAt = status === 'RESOLVED' || status === 'REJECTED' ? nowIso() : null;
  db.prepare(`UPDATE claims SET status = ?, resolution_notes = ?, resolved_at = COALESCE(?, resolved_at) WHERE id = ?`)
    .run(status, resolutionNotes || null, resolvedAt, req.params.id);

  writeAuditLog({
    companyId: COMPANY_ID,
    user,
    action: 'CLAIM_UPDATED',
    entityType: 'CLAIM',
    entityId: req.params.id,
    newValues: { status, resolutionNotes },
    ipAddress: req.ip,
  });
  res.json({ ok: true });
});

// Settings & Configurable Categories / Lookups / Roles & Menus / Users & Audit Logs
apiRouter.get('/settings', requirePermission('admin.manage'), (_req, res) => {
  const categories = db.prepare('SELECT * FROM package_categories ORDER BY name').all();
  const serviceTypes = db.prepare('SELECT * FROM service_types ORDER BY estimated_hours, name').all();
  const agencies = db.prepare(`
    SELECT a.*, c.name AS city_name, z.name AS zone_name
    FROM agencies a
    JOIN cities c ON c.id = a.city_id
    LEFT JOIN zones z ON z.id = a.zone_id
    ORDER BY a.is_hub DESC, a.name
  `).all();
  const cities = db.prepare('SELECT * FROM cities ORDER BY name').all();
  const zones = db.prepare(`
    SELECT z.*, c.name AS city_name FROM zones z JOIN cities c ON c.id = z.city_id ORDER BY c.name, z.name
  `).all();
  const partners = db.prepare('SELECT * FROM partners ORDER BY name').all();
  const lookups = db.prepare(`
    SELECT * FROM lookup_options ORDER BY list_key ASC, sort_order ASC, label ASC
  `).all();
  const appMenus = db.prepare('SELECT * FROM app_menus ORDER BY sort_order ASC').all();
  const permissions = db.prepare('SELECT * FROM permissions ORDER BY module ASC, name ASC').all();

  const rawRoles = db.prepare('SELECT * FROM roles ORDER BY is_system DESC, name ASC').all() as any[];
  const roles = rawRoles.map(r => {
    const permission_ids = (
      db.prepare('SELECT permission_id FROM role_permissions WHERE role_id = ?').all(r.id) as { permission_id: string }[]
    ).map(x => x.permission_id);
    const menu_keys = (
      db.prepare('SELECT menu_key FROM role_menus WHERE role_id = ?').all(r.id) as { menu_key: string }[]
    ).map(x => x.menu_key);
    const user_count = (
      db.prepare('SELECT COUNT(*) AS c FROM user_roles WHERE role_id = ?').get(r.id) as { c: number }
    ).c;
    return { ...r, permission_ids, menu_keys, user_count };
  });

  const rawUsers = db.prepare(`
    SELECT u.id, u.email, u.phone, u.first_name, u.last_name, u.account_type,
      u.partner_id, u.customer_id, u.is_active, u.token_version, u.force_logout_reason,
      u.last_login_at, u.created_at,
      p.name AS partner_name, c.full_name AS customer_name
    FROM users u
    LEFT JOIN partners p ON p.id = u.partner_id
    LEFT JOIN customers c ON c.id = u.customer_id
    ORDER BY u.created_at ASC
  `).all() as any[];

  const users = rawUsers.map(u => {
    const uRoles = db.prepare(`
      SELECT r.id, r.code, r.name FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = ?
    `).all(u.id) as { id: string; code: string; name: string }[];
    const uAgencies = db.prepare(`
      SELECT a.id, a.name, ua.is_default FROM user_agencies ua JOIN agencies a ON a.id = ua.agency_id WHERE ua.user_id = ?
    `).all(u.id) as { id: string; name: string; is_default: number }[];
    const menu_overrides = db.prepare(
      'SELECT menu_key, is_allowed FROM user_menu_overrides WHERE user_id = ?'
    ).all(u.id) as { menu_key: string; is_allowed: number }[];

    return {
      ...u,
      role_id: uRoles[0]?.id || null,
      role_code: uRoles[0]?.code || null,
      role_name: uRoles.map(r => r.name).join(', ') || 'Aucune fonction',
      role_ids: uRoles.map(r => r.id),
      role_codes: uRoles.map(r => r.code),
      agency_ids: uAgencies.map(a => a.id),
      agency_names: uAgencies.map(a => a.name),
      menu_overrides,
      effective_menus: computeUserEffectiveMenus(u.id),
    };
  });

  const auditLogs = db.prepare('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 60').all();

  res.json({
    categories,
    serviceTypes,
    agencies,
    cities,
    zones,
    partners,
    lookups,
    appMenus,
    permissions,
    roles,
    users,
    auditLogs,
  });
});

// Configurable Dropdown Options CRUD
apiRouter.post('/settings/lookups', requirePermission('admin.manage'), (req: AuthedRequest, res) => {
  const user = req.user!;
  const { listKey, code, label, description, sortOrder } = req.body || {};
  if (!listKey || !code || !label) {
    res.status(400).json({ error: 'Liste, code et libellé requis.' });
    return;
  }

  const normalizedCode = String(code).trim().toUpperCase().replace(/\s+/g, '_');
  const id = uuid();
  try {
    db.prepare(`
      INSERT INTO lookup_options (id, company_id, list_key, code, label, description, sort_order, is_active, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)
    `).run(id, COMPANY_ID, String(listKey).trim(), normalizedCode, String(label).trim(), description || null, Number(sortOrder) || 50, nowIso());

    writeAuditLog({
      companyId: COMPANY_ID,
      user,
      action: 'LOOKUP_OPTION_CREATED',
      entityType: 'LOOKUP_OPTION',
      entityId: id,
      newValues: { listKey, code: normalizedCode, label },
      ipAddress: req.ip,
    });
    res.status(201).json({ id, code: normalizedCode });
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Ce code existe déjà dans cette liste.' });
  }
});

apiRouter.patch('/settings/lookups/:id', requirePermission('admin.manage'), (req: AuthedRequest, res) => {
  const user = req.user!;
  const existing = db.prepare('SELECT * FROM lookup_options WHERE id = ?').get(req.params.id) as Record<string, any> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Option introuvable.' });
    return;
  }
  const { label, description, sortOrder, isActive } = req.body || {};
  db.prepare(`
    UPDATE lookup_options SET label = ?, description = ?, sort_order = ?, is_active = ? WHERE id = ?
  `).run(
    label !== undefined ? String(label).trim() : existing.label,
    description !== undefined ? (description || null) : existing.description,
    sortOrder !== undefined ? Number(sortOrder) : existing.sort_order,
    isActive !== undefined ? (isActive ? 1 : 0) : existing.is_active,
    req.params.id
  );
  writeAuditLog({
    companyId: COMPANY_ID,
    user,
    action: 'LOOKUP_OPTION_UPDATED',
    entityType: 'LOOKUP_OPTION',
    entityId: req.params.id,
    oldValues: { label: existing.label, is_active: existing.is_active },
    newValues: { label, sortOrder, isActive },
    ipAddress: req.ip,
  });
  res.json({ ok: true });
});

apiRouter.post('/settings/categories', requirePermission('admin.manage'), (req: AuthedRequest, res) => {
  const user = req.user!;
  const { code, name, description, requiresFragileHandling, maxWeightKg } = req.body || {};
  if (!code || !name) {
    res.status(400).json({ error: 'Code et nom requis.' });
    return;
  }
  const id = uuid();
  try {
    db.prepare(`
      INSERT INTO package_categories (id, company_id, code, name, description, requires_fragile_handling, max_weight_kg, is_active)
      VALUES (?, ?, ?, ?, ?, ?, ?, 1)
    `).run(id, COMPANY_ID, String(code).trim().toUpperCase(), name, description || null, requiresFragileHandling ? 1 : 0, Number(maxWeightKg) || 100);

    writeAuditLog({
      companyId: COMPANY_ID,
      user,
      action: 'CATEGORY_CREATED',
      entityType: 'PACKAGE_CATEGORY',
      entityId: id,
      newValues: { code, name },
      ipAddress: req.ip,
    });
    res.status(201).json({ id });
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Code catégorie déjà utilisé.' });
  }
});

apiRouter.patch('/settings/categories/:id', requirePermission('admin.manage'), (req: AuthedRequest, res) => {
  const user = req.user!;
  const { isActive } = req.body || {};
  db.prepare('UPDATE package_categories SET is_active = ? WHERE id = ?').run(isActive ? 1 : 0, req.params.id);
  writeAuditLog({
    companyId: COMPANY_ID,
    user,
    action: 'CATEGORY_TOGGLED',
    entityType: 'PACKAGE_CATEGORY',
    entityId: req.params.id,
    newValues: { isActive: Boolean(isActive) },
    ipAddress: req.ip,
  });
  res.json({ ok: true });
});

apiRouter.post('/settings/service-types', requirePermission('admin.manage'), (req: AuthedRequest, res) => {
  const user = req.user!;
  const { code, name, description, estimatedHours } = req.body || {};
  if (!code || !name) {
    res.status(400).json({ error: 'Code et libellé du service requis.' });
    return;
  }
  const id = uuid();
  try {
    db.prepare(`
      INSERT INTO service_types (id, company_id, code, name, description, estimated_hours, is_active)
      VALUES (?, ?, ?, ?, ?, ?, 1)
    `).run(id, COMPANY_ID, String(code).trim().toUpperCase(), String(name).trim(), description || null, Number(estimatedHours) || 24);
    writeAuditLog({
      companyId: COMPANY_ID,
      user,
      action: 'SERVICE_TYPE_CREATED',
      entityType: 'SERVICE_TYPE',
      entityId: id,
      newValues: { code, name, estimatedHours },
      ipAddress: req.ip,
    });
    res.status(201).json({ id });
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Code service déjà utilisé.' });
  }
});

apiRouter.patch('/settings/service-types/:id', requirePermission('admin.manage'), (req: AuthedRequest, res) => {
  const user = req.user!;
  const { isActive } = req.body || {};
  db.prepare('UPDATE service_types SET is_active = ? WHERE id = ?').run(isActive ? 1 : 0, req.params.id);
  writeAuditLog({
    companyId: COMPANY_ID,
    user,
    action: 'SERVICE_TYPE_TOGGLED',
    entityType: 'SERVICE_TYPE',
    entityId: req.params.id,
    newValues: { isActive: Boolean(isActive) },
    ipAddress: req.ip,
  });
  res.json({ ok: true });
});

apiRouter.post('/settings/cities', requirePermission('admin.manage'), (req: AuthedRequest, res) => {
  const user = req.user!;
  const { code, name } = req.body || {};
  if (!code || !name) {
    res.status(400).json({ error: 'Code et nom de la ville requis.' });
    return;
  }
  const codeUpper = String(code).trim().toUpperCase();
  const existing = db.prepare('SELECT id FROM cities WHERE UPPER(code) = ?').get(codeUpper);
  if (existing) {
    res.status(400).json({ error: `Le code ville « ${codeUpper} » existe déjà.` });
    return;
  }
  const id = uuid();
  const country = db.prepare('SELECT id FROM countries LIMIT 1').get() as { id: string } | undefined;
  db.prepare('INSERT INTO cities (id, country_id, code, name, is_active) VALUES (?, ?, ?, ?, 1)')
    .run(id, country?.id || 'ctry-ci', codeUpper, String(name).trim());
  writeAuditLog({
    companyId: COMPANY_ID,
    user,
    action: 'CITY_CREATED',
    entityType: 'CITY',
    entityId: id,
    newValues: { code: codeUpper, name },
    ipAddress: req.ip,
  });
  res.status(201).json({ id });
});

apiRouter.patch('/settings/cities/:id', requirePermission('admin.manage'), (req: AuthedRequest, res) => {
  const user = req.user!;
  const { isActive } = req.body || {};
  db.prepare('UPDATE cities SET is_active = ? WHERE id = ?').run(isActive ? 1 : 0, req.params.id);
  writeAuditLog({
    companyId: COMPANY_ID,
    user,
    action: 'CITY_TOGGLED',
    entityType: 'CITY',
    entityId: req.params.id,
    newValues: { isActive: Boolean(isActive) },
    ipAddress: req.ip,
  });
  res.json({ ok: true });
});

apiRouter.post('/settings/partners', requirePermission('admin.manage'), (req: AuthedRequest, res) => {
  const user = req.user!;
  const { code, name, partnerType, contactName, phone, email, citiesCovered } = req.body || {};
  if (!code || !name || !contactName || !phone) {
    res.status(400).json({ error: 'Code, nom, contact et téléphone requis.' });
    return;
  }
  const id = uuid();
  try {
    db.prepare(`
      INSERT INTO partners (id, company_id, code, name, partner_type, contact_name, phone, email, cities_covered, is_active)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
    `).run(id, COMPANY_ID, String(code).trim().toUpperCase(), String(name).trim(), partnerType || 'CARRIER', contactName, phone, email || null, citiesCovered || 'Abidjan');
    writeAuditLog({
      companyId: COMPANY_ID,
      user,
      action: 'PARTNER_CREATED',
      entityType: 'PARTNER',
      entityId: id,
      newValues: { code, name, partnerType },
      ipAddress: req.ip,
    });
    res.status(201).json({ id });
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Code partenaire déjà utilisé.' });
  }
});

apiRouter.patch('/settings/partners/:id', requirePermission('admin.manage'), (req: AuthedRequest, res) => {
  const { isActive } = req.body || {};
  db.prepare('UPDATE partners SET is_active = ? WHERE id = ?').run(isActive ? 1 : 0, req.params.id);
  res.json({ ok: true });
});

apiRouter.post('/settings/agencies', requirePermission('admin.manage'), (req: AuthedRequest, res) => {
  const user = req.user!;
  const { code, name, cityId, address, phone, email, isHub } = req.body || {};
  if (!code || !name || !cityId || !address || !phone) {
    res.status(400).json({ error: 'Code, nom, ville, adresse et téléphone requis.' });
    return;
  }

  const agId = uuid();
  const whId = uuid();
  const transitId = uuid();
  const codeUpper = String(code).trim().toUpperCase();

  try {
    const tx = db.transaction(() => {
      db.prepare(`
        INSERT INTO agencies (id, company_id, city_id, code, name, address, phone, email, is_hub, is_active)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
      `).run(agId, COMPANY_ID, cityId, codeUpper, name, address, phone, email || null, isHub ? 1 : 0);

      db.prepare(`
        INSERT INTO warehouses (id, agency_id, code, name, description, is_active)
        VALUES (?, ?, ?, ?, 'Entrepôt principal de l''agence', 1)
      `).run(whId, agId, `WH-${codeUpper}-01`, `Entrepôt ${name}`);

      db.prepare(`
        INSERT INTO storage_locations (id, warehouse_id, parent_id, code, name, location_type, max_capacity, max_weight_kg, current_count, is_active)
        VALUES (?, ?, NULL, ?, 'Zone de Transit', 'TRANSIT', 100, 2000, 0, 1)
      `).run(transitId, whId, `${codeUpper}-TRANSIT`);

      writeAuditLog({
        companyId: COMPANY_ID,
        user,
        action: 'AGENCY_CREATED',
        entityType: 'AGENCY',
        entityId: agId,
        newValues: { code: codeUpper, name },
        ipAddress: req.ip,
      });
    });
    tx();
    res.status(201).json({ id: agId });
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Impossible de créer cette agence (code déjà utilisé ?).' });
  }
});

apiRouter.patch('/settings/agencies/:id', requirePermission('admin.manage'), (req: AuthedRequest, res) => {
  const { isActive } = req.body || {};
  db.prepare('UPDATE agencies SET is_active = ? WHERE id = ?').run(isActive ? 1 : 0, req.params.id);
  res.json({ ok: true });
});

// Functions / Roles & Configurable Menus + Permissions
apiRouter.post('/settings/roles', requirePermission('admin.manage'), (req: AuthedRequest, res) => {
  const user = req.user!;
  const { code, name, description, permissionIds, menuKeys } = req.body || {};
  if (!code || !name) {
    res.status(400).json({ error: 'Code et intitulé de fonction requis.' });
    return;
  }

  const roleId = uuid();
  const codeUpper = String(code).trim().toUpperCase().replace(/\s+/g, '_');

  try {
    const tx = db.transaction(() => {
      db.prepare(`
        INSERT INTO roles (id, company_id, code, name, description, is_system, is_active)
        VALUES (?, ?, ?, ?, ?, 0, 1)
      `).run(roleId, COMPANY_ID, codeUpper, String(name).trim(), description || null);

      if (Array.isArray(permissionIds)) {
        for (const pId of permissionIds) {
          db.prepare('INSERT OR IGNORE INTO role_permissions (role_id, permission_id) VALUES (?, ?)').run(roleId, pId);
        }
      }
      if (Array.isArray(menuKeys)) {
        for (const mk of menuKeys) {
          db.prepare('INSERT OR IGNORE INTO role_menus (role_id, menu_key) VALUES (?, ?)').run(roleId, mk);
        }
      }

      writeAuditLog({
        companyId: COMPANY_ID,
        user,
        action: 'ROLE_CREATED',
        entityType: 'ROLE',
        entityId: roleId,
        newValues: { code: codeUpper, name, menuKeys, permissionIds },
        ipAddress: req.ip,
      });
    });

    tx();
    res.status(201).json({ id: roleId, code: codeUpper });
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Ce code de fonction existe déjà.' });
  }
});

apiRouter.patch('/settings/roles/:id', requirePermission('admin.manage'), (req: AuthedRequest, res) => {
  const user = req.user!;
  const existing = db.prepare('SELECT * FROM roles WHERE id = ?').get(req.params.id) as Record<string, any> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Fonction introuvable.' });
    return;
  }

  const { name, description, isActive, permissionIds, menuKeys } = req.body || {};

  if (existing.code === 'ADMIN' && isActive === false) {
    res.status(400).json({ error: 'La fonction Administrateur Général ne peut pas être désactivée.' });
    return;
  }

  const tx = db.transaction(() => {
    const nextActive = isActive !== undefined ? (isActive ? 1 : 0) : existing.is_active;
    db.prepare('UPDATE roles SET name = ?, description = ?, is_active = ? WHERE id = ?')
      .run(
        name !== undefined ? String(name).trim() : existing.name,
        description !== undefined ? (description || null) : existing.description,
        nextActive,
        existing.id
      );

    if (Array.isArray(permissionIds)) {
      db.prepare('DELETE FROM role_permissions WHERE role_id = ?').run(existing.id);
      for (const pId of permissionIds) {
        db.prepare('INSERT OR IGNORE INTO role_permissions (role_id, permission_id) VALUES (?, ?)').run(existing.id, pId);
      }
    }

    if (Array.isArray(menuKeys)) {
      db.prepare('DELETE FROM role_menus WHERE role_id = ?').run(existing.id);
      for (const mk of menuKeys) {
        db.prepare('INSERT OR IGNORE INTO role_menus (role_id, menu_key) VALUES (?, ?)').run(existing.id, mk);
      }
    }

    if (nextActive === 0) {
      // Force disconnect users whose role was deactivated
      db.prepare(`
        UPDATE users
        SET token_version = token_version + 1,
            force_logout_reason = 'Votre fonction système a été désactivée par un administrateur.'
        WHERE id IN (SELECT user_id FROM user_roles WHERE role_id = ?)
      `).run(existing.id);
    }

    writeAuditLog({
      companyId: COMPANY_ID,
      user,
      action: 'ROLE_UPDATED',
      entityType: 'ROLE',
      entityId: existing.id,
      newValues: { name, isActive: nextActive, menuKeys, permissionIds },
      ipAddress: req.ip,
    });
  });

  tx();
  res.json({ ok: true });
});

// User Lifecycle, Function/Menu Assignment & Immediate Forced Disconnection
apiRouter.post('/settings/users', requirePermission('admin.manage'), (req: AuthedRequest, res) => {
  const user = req.user!;
  const {
    email,
    phone,
    firstName,
    lastName,
    password,
    accountType,
    roleId,
    roleCode,
    roleIds,
    agencyId,
    agencyIds,
    partnerId,
    customerId,
    customMenus,
  } = req.body || {};

  if (!email || !firstName || !lastName || !password) {
    res.status(400).json({ error: 'E-mail, prénom, nom et mot de passe requis.' });
    return;
  }
  if (String(password).trim().length < 6) {
    res.status(400).json({ error: 'Le mot de passe doit contenir au moins 6 caractères.' });
    return;
  }

  let resolvedRoleIds: string[] = [];
  if (Array.isArray(roleIds) && roleIds.length > 0) {
    resolvedRoleIds = roleIds;
  } else if (roleId) {
    resolvedRoleIds = [roleId];
  } else if (roleCode) {
    const r = db.prepare('SELECT id FROM roles WHERE code = ?').get(roleCode) as { id: string } | undefined;
    if (r) resolvedRoleIds = [r.id];
  }

  if (resolvedRoleIds.length === 0) {
    res.status(400).json({ error: 'Veuillez attribuer au moins une fonction au compte.' });
    return;
  }

  const resolvedAccountType = ['INTERNAL', 'PARTNER', 'CUSTOMER'].includes(accountType) ? accountType : 'INTERNAL';
  const resolvedAgencies: string[] = Array.isArray(agencyIds) ? agencyIds : agencyId ? [agencyId] : [];
  const newUserId = uuid();
  const t = nowIso();

  try {
    const tx = db.transaction(() => {
      db.prepare(`
        INSERT INTO users (
          id, company_id, email, phone, password_hash, first_name, last_name,
          account_type, partner_id, customer_id, is_active, token_version, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, ?)
      `).run(
        newUserId,
        COMPANY_ID,
        String(email).trim().toLowerCase(),
        phone || '+225 00 00 00 00',
        hashPassword(String(password).trim()),
        String(firstName).trim(),
        String(lastName).trim(),
        resolvedAccountType,
        resolvedAccountType === 'PARTNER' ? partnerId || null : null,
        resolvedAccountType === 'CUSTOMER' ? customerId || null : null,
        t
      );

      for (const rId of resolvedRoleIds) {
        db.prepare('INSERT OR IGNORE INTO user_roles (user_id, role_id, assigned_at) VALUES (?, ?, ?)').run(newUserId, rId, t);
      }

      for (let i = 0; i < resolvedAgencies.length; i++) {
        db.prepare('INSERT OR IGNORE INTO user_agencies (user_id, agency_id, is_default, assigned_at) VALUES (?, ?, ?, ?)').run(
          newUserId,
          resolvedAgencies[i],
          i === 0 ? 1 : 0,
          t
        );
      }

      if (customMenus && typeof customMenus === 'object') {
        for (const [mKey, mode] of Object.entries(customMenus as Record<string, string>)) {
          if (mode === 'allow' || mode === 'deny') {
            db.prepare('INSERT OR REPLACE INTO user_menu_overrides (user_id, menu_key, is_allowed) VALUES (?, ?, ?)').run(
              newUserId,
              mKey,
              mode === 'allow' ? 1 : 0
            );
          }
        }
      }

      writeAuditLog({
        companyId: COMPANY_ID,
        user,
        action: 'USER_CREATED',
        entityType: 'USER',
        entityId: newUserId,
        newValues: { email, accountType: resolvedAccountType, roleIds: resolvedRoleIds, agencyIds: resolvedAgencies },
        ipAddress: req.ip,
      });
    });

    tx();
    res.status(201).json({ id: newUserId });
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Impossible de créer ce compte (e-mail déjà utilisé ?).' });
  }
});

apiRouter.patch('/settings/users/:id', requirePermission('admin.manage'), (req: AuthedRequest, res) => {
  const actor = req.user!;
  const target = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id) as Record<string, any> | undefined;
  if (!target) {
    res.status(404).json({ error: 'Utilisateur introuvable.' });
    return;
  }

  const {
    firstName,
    lastName,
    phone,
    accountType,
    roleIds,
    agencyIds,
    partnerId,
    customerId,
    isActive,
    password,
    customMenus,
    reason,
  } = req.body || {};

  if (target.id === actor.id && isActive === false) {
    res.status(400).json({ error: 'Vous ne pouvez pas désactiver votre propre session administrateur active.' });
    return;
  }

  if (Array.isArray(roleIds) && roleIds.length === 0) {
    res.status(400).json({ error: 'Veuillez attribuer au moins une fonction à cet utilisateur.' });
    return;
  }

  if (password !== undefined && String(password).trim().length > 0 && String(password).trim().length < 6) {
    res.status(400).json({ error: 'Le nouveau mot de passe doit contenir au moins 6 caractères.' });
    return;
  }

  const nextActive = isActive !== undefined ? (isActive ? 1 : 0) : target.is_active;
  const shouldRevoke = nextActive === 0 && target.is_active === 1;
  const t = nowIso();

  const tx = db.transaction(() => {
    const nextTokenVersion = shouldRevoke ? (target.token_version ?? 1) + 1 : (target.token_version ?? 1);
    const logoutReason = shouldRevoke
      ? reason || 'Votre compte a été désactivé car vous ne faites plus partie des effectifs actifs.'
      : nextActive === 1
      ? null
      : target.force_logout_reason;

    const nextAccountType = accountType && ['INTERNAL', 'PARTNER', 'CUSTOMER'].includes(accountType)
      ? accountType
      : target.account_type;

    db.prepare(`
      UPDATE users
      SET first_name = ?, last_name = ?, phone = ?, account_type = ?,
          partner_id = ?, customer_id = ?, is_active = ?,
          token_version = ?, force_logout_reason = ?
      WHERE id = ?
    `).run(
      firstName !== undefined ? String(firstName).trim() : target.first_name,
      lastName !== undefined ? String(lastName).trim() : target.last_name,
      phone !== undefined ? String(phone).trim() : target.phone,
      nextAccountType,
      nextAccountType === 'PARTNER' ? (partnerId !== undefined ? partnerId || null : target.partner_id) : null,
      nextAccountType === 'CUSTOMER' ? (customerId !== undefined ? customerId || null : target.customer_id) : null,
      nextActive,
      nextTokenVersion,
      logoutReason,
      target.id
    );

    if (password && String(password).trim().length >= 6) {
      db.prepare('UPDATE users SET password_hash = ?, token_version = token_version + 1 WHERE id = ?').run(
        hashPassword(String(password).trim()),
        target.id
      );
    }

    if (Array.isArray(roleIds)) {
      db.prepare('DELETE FROM user_roles WHERE user_id = ?').run(target.id);
      for (const rId of roleIds) {
        db.prepare('INSERT OR IGNORE INTO user_roles (user_id, role_id, assigned_at) VALUES (?, ?, ?)').run(target.id, rId, t);
      }
    }

    if (Array.isArray(agencyIds)) {
      db.prepare('DELETE FROM user_agencies WHERE user_id = ?').run(target.id);
      for (let i = 0; i < agencyIds.length; i++) {
        db.prepare('INSERT OR IGNORE INTO user_agencies (user_id, agency_id, is_default, assigned_at) VALUES (?, ?, ?, ?)').run(
          target.id,
          agencyIds[i],
          i === 0 ? 1 : 0,
          t
        );
      }
    }

    if (customMenus && typeof customMenus === 'object') {
      db.prepare('DELETE FROM user_menu_overrides WHERE user_id = ?').run(target.id);
      for (const [mKey, mode] of Object.entries(customMenus as Record<string, string>)) {
        if (mode === 'allow' || mode === 'deny') {
          db.prepare('INSERT OR REPLACE INTO user_menu_overrides (user_id, menu_key, is_allowed) VALUES (?, ?, ?)').run(
            target.id,
            mKey,
            mode === 'allow' ? 1 : 0
          );
        }
      }
    }

    writeAuditLog({
      companyId: COMPANY_ID,
      user: actor,
      action: shouldRevoke ? 'USER_DEACTIVATED_AND_DISCONNECTED' : 'USER_UPDATED',
      entityType: 'USER',
      entityId: target.id,
      oldValues: { is_active: target.is_active },
      newValues: { is_active: nextActive, roleIds, agencyIds },
      ipAddress: req.ip,
    });
  });

  tx();
  res.json({ ok: true });
});

apiRouter.post('/settings/users/:id/disconnect', requirePermission('admin.manage'), (req: AuthedRequest, res) => {
  const actor = req.user!;
  const target = db.prepare('SELECT id, email, first_name, last_name, token_version FROM users WHERE id = ?').get(req.params.id) as
    | { id: string; email: string; first_name: string; last_name: string; token_version: number }
    | undefined;

  if (!target) {
    res.status(404).json({ error: 'Utilisateur introuvable.' });
    return;
  }

  if (target.id === actor.id) {
    res.status(400).json({ error: 'Utilisez le bouton Déconnexion de votre barre latérale pour fermer votre propre session.' });
    return;
  }

  const { reason, deactivate } = req.body || {};
  const msg =
    reason ||
    (deactivate
      ? 'Votre compte a été désactivé car vous ne faites plus partie des effectifs actifs.'
      : 'Votre session a été déconnectée à distance par un administrateur.');

  const tx = db.transaction(() => {
    if (deactivate) {
      db.prepare(`
        UPDATE users SET is_active = 0, token_version = token_version + 1, force_logout_reason = ? WHERE id = ?
      `).run(msg, target.id);
    } else {
      db.prepare(`
        UPDATE users SET token_version = token_version + 1, force_logout_reason = ? WHERE id = ?
      `).run(msg, target.id);
    }

    writeAuditLog({
      companyId: COMPANY_ID,
      user: actor,
      action: deactivate ? 'USER_DEACTIVATED_AND_DISCONNECTED' : 'USER_FORCE_DISCONNECTED',
      entityType: 'USER',
      entityId: target.id,
      newValues: { email: target.email, deactivate: Boolean(deactivate), reason: msg },
      ipAddress: req.ip,
    });
  });

  tx();
  res.json({ ok: true, message: `${target.first_name} ${target.last_name} a été déconnecté(e) immédiatement.` });
});
