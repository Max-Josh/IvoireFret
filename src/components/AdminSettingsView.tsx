import React, { useEffect, useState } from 'react';
import {
  Building2,
  Check,
  Edit3,
  ListChecks,
  PowerOff,
  Shield,
  SlidersHorizontal,
  UserCheck,
  UserPlus,
  Users,
  WifiOff,
  X,
} from 'lucide-react';
import {
  apiFetch,
  CLAIM_STATUS_LABELS,
  formatDateTime,
  getLookupOptions,
  lookupLabel,
  statusLabel,
  statusTextColor,
} from '../lib/api.ts';
import type { AuthUser, CatalogData, LookupOption } from '../types.ts';
import { APP_IMAGES, ModuleInfoBanner } from './InfoMediaBanner.tsx';

interface AdminSettingsViewProps {
  user: AuthUser;
  onUserRefresh?: () => Promise<void>;
}

type SubTabKey = 'customers' | 'claims' | 'lists' | 'roles' | 'users' | 'agencies' | 'audit';
type ListSectionKey = string; // either a lookup_options list_key or '__categories' | '__services' | '__cities' | '__partners'

const LOOKUP_LIST_METADATA: { key: string; label: string; hint: string }[] = [
  { key: 'reception_mode', label: 'Modes de réception / dépôt', hint: 'Dépôt agence, enlèvement domicile, etc.' },
  { key: 'delivery_mode', label: 'Modes de livraison', hint: 'Retrait agence, livraison domicile, etc.' },
  { key: 'payment_timing', label: 'Moments de paiement', hint: 'Avant expédition, après livraison, etc.' },
  { key: 'payment_method', label: 'Méthodes de paiement', hint: 'Mobile Money, espèces, virement, etc.' },
  { key: 'payment_provider', label: 'Opérateurs de paiement', hint: 'Orange Money, Wave, MTN, Moov, caisse, etc.' },
  { key: 'pickup_slot', label: "Créneaux d'enlèvement", hint: 'Plages horaires portail client.' },
  { key: 'customer_type', label: 'Types de clients', hint: 'Particulier, entreprise, institution, etc.' },
  { key: 'payment_terms', label: 'Conditions de paiement client', hint: 'Prépayé, postpayé, échéances.' },
  { key: 'claim_type', label: 'Motifs de réclamation', hint: 'Retard, casse, perte, facturation, etc.' },
  { key: 'delivery_failure_outcome', label: "Motifs d'échec livraison", hint: 'Absent, adresse incorrecte, reporté, etc.' },
  { key: 'location_type', label: "Types d'emplacements entrepôt", hint: 'Zone, allée, étagère, casier, transit.' },
  { key: 'partner_type', label: 'Types de partenaires transport', hint: 'Transporteur externe, flotte interne, etc.' },
  { key: 'account_type', label: 'Types de comptes utilisateurs', hint: 'Interne, partenaire, client.' },
];

export function AdminSettingsView({ user, onUserRefresh }: AdminSettingsViewProps) {
  const canAdmin = user.roles.includes('ADMIN') || user.permissions.includes('admin.manage');
  const [subTab, setSubTab] = useState<SubTabKey>(canAdmin ? 'lists' : 'customers');

  const [customers, setCustomers] = useState<any[]>([]);
  const [claims, setClaims] = useState<any[]>([]);
  const [packages, setPackages] = useState<any[]>([]);
  const [catalog, setCatalog] = useState<CatalogData | null>(null);
  const [settings, setSettings] = useState<any>(null);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // Customers & Claims forms
  const [newCustomer, setNewCustomer] = useState({
    customerType: 'INDIVIDUAL',
    fullName: '',
    phone: '',
    address: '',
    cityId: 'city-abj',
    paymentTerms: 'PREPAID',
  });
  const [newClaim, setNewClaim] = useState({ packageId: '', claimType: 'DELAY', description: '' });

  // Lists & Reference catalogs state
  const [activeListKey, setActiveListKey] = useState<ListSectionKey>('reception_mode');
  const [newLookup, setNewLookup] = useState({ code: '', label: '', description: '', sortOrder: '50' });
  const [editingLookupId, setEditingLookupId] = useState<string | null>(null);
  const [editingLookupLabel, setEditingLookupLabel] = useState('');
  const [editingLookupOrder, setEditingLookupOrder] = useState('10');

  const [newCategory, setNewCategory] = useState({ code: '', name: '', description: '', maxWeightKg: '50', requiresFragileHandling: false });
  const [newServiceType, setNewServiceType] = useState({ code: '', name: '', description: '', estimatedHours: '24' });
  const [newCity, setNewCity] = useState({ code: '', name: '' });
  const [newPartner, setNewPartner] = useState({ code: '', name: '', partnerType: 'CARRIER', contactName: '', phone: '', email: '', citiesCovered: '' });

  // Roles & Menus state
  const [editingRoleId, setEditingRoleId] = useState<string | null>(null);
  const [roleForm, setRoleForm] = useState({
    code: '',
    name: '',
    description: '',
    menuKeys: [] as string[],
    permissionIds: [] as string[],
  });

  // Users & Sessions state
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [userForm, setUserForm] = useState({
    email: '',
    firstName: '',
    lastName: '',
    phone: '+225 07 ',
    password: '',
    accountType: 'INTERNAL',
    roleIds: [] as string[],
    agencyIds: [] as string[],
    partnerId: '',
    customerId: '',
    isActive: true,
    customMenus: {} as Record<string, 'inherit' | 'allow' | 'deny'>,
  });

  // Agencies state
  const [newAgency, setNewAgency] = useState({ code: '', name: '', cityId: 'city-abj', address: '', phone: '', email: '', isHub: false });

  async function loadAll() {
    try {
      const promises: [
        Promise<{ customers: any[] }>,
        Promise<{ claims: any[] }>,
        Promise<{ packages: any[] }>,
        Promise<CatalogData>,
        Promise<any | null>
      ] = [
        apiFetch<{ customers: any[] }>('/api/customers'),
        apiFetch<{ claims: any[] }>('/api/claims'),
        apiFetch<{ packages: any[] }>('/api/packages'),
        apiFetch<CatalogData>('/api/public/catalog'),
        canAdmin ? apiFetch<any>('/api/settings') : Promise.resolve(null),
      ];
      const [cRes, clRes, pkRes, catRes, sRes] = await Promise.all(promises);
      setCustomers(cRes.customers);
      setClaims(clRes.claims);
      setPackages(pkRes.packages);
      setCatalog(catRes);
      if (sRes) setSettings(sRes);

      if (!newClaim.packageId && pkRes.packages.length > 0) {
        setNewClaim(prev => ({ ...prev, packageId: pkRes.packages[0].id }));
      }
      const cTypes = getLookupOptions(catRes, 'customer_type');
      const pTerms = getLookupOptions(catRes, 'payment_terms');
      const clTypes = getLookupOptions(catRes, 'claim_type');
      const ptTypes = getLookupOptions(catRes, 'partner_type');
      setNewCustomer(prev => ({
        ...prev,
        customerType: cTypes.some(o => o.code === prev.customerType) ? prev.customerType : cTypes[0]?.code || prev.customerType,
        paymentTerms: pTerms.some(o => o.code === prev.paymentTerms) ? prev.paymentTerms : pTerms[0]?.code || prev.paymentTerms,
        cityId: catRes.cities.some(c => c.id === prev.cityId) ? prev.cityId : catRes.cities[0]?.id || prev.cityId,
      }));
      setNewClaim(prev => ({
        ...prev,
        claimType: clTypes.some(o => o.code === prev.claimType) ? prev.claimType : clTypes[0]?.code || prev.claimType,
      }));
      setNewPartner(prev => ({
        ...prev,
        partnerType: ptTypes.some(o => o.code === prev.partnerType) ? prev.partnerType : ptTypes[0]?.code || prev.partnerType,
      }));
    } catch (err: any) {
      setError(err.message);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  function resetAlerts() {
    setError('');
    setSuccess('');
  }

  // ---------------- Customers ----------------
  async function handleAddCustomer(e: React.FormEvent) {
    e.preventDefault();
    resetAlerts();
    try {
      const res = await apiFetch<{ reference: string }>('/api/customers', {
        method: 'POST',
        body: JSON.stringify(newCustomer),
      });
      setSuccess(`Client ${res.reference} enregistré.`);
      setNewCustomer(prev => ({ ...prev, fullName: '', phone: '', address: '' }));
      await loadAll();
    } catch (err: any) {
      setError(err.message);
    }
  }

  // ---------------- Claims ----------------
  async function handleAddClaim(e: React.FormEvent) {
    e.preventDefault();
    resetAlerts();
    try {
      const res = await apiFetch<{ claimNumber: string }>('/api/claims', {
        method: 'POST',
        body: JSON.stringify(newClaim),
      });
      setSuccess(`Réclamation ${res.claimNumber} ouverte.`);
      setNewClaim(prev => ({ ...prev, description: '' }));
      await loadAll();
    } catch (err: any) {
      setError(err.message);
    }
  }

  async function handleUpdateClaimStatus(id: string, status: 'INVESTIGATING' | 'RESOLVED' | 'REJECTED') {
    resetAlerts();
    const notesByStatus: Record<string, string> = {
      INVESTIGATING: 'Dossier pris en charge pour investigation',
      RESOLVED: 'Traitée et clôturée par le service client',
      REJECTED: 'Réclamation classée sans suite après vérification',
    };
    try {
      await apiFetch(`/api/claims/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status, resolutionNotes: notesByStatus[status] }),
      });
      setSuccess(`Réclamation mise à jour (${statusLabel(CLAIM_STATUS_LABELS, status)}).`);
      await loadAll();
    } catch (err: any) {
      setError(err.message);
    }
  }

  // ---------------- Configurable Lookups & Catalogs ----------------
  async function handleAddLookup(e: React.FormEvent) {
    e.preventDefault();
    resetAlerts();
    try {
      const res = await apiFetch<{ code: string }>('/api/settings/lookups', {
        method: 'POST',
        body: JSON.stringify({
          listKey: activeListKey,
          code: newLookup.code,
          label: newLookup.label,
          description: newLookup.description,
          sortOrder: Number(newLookup.sortOrder) || 50,
        }),
      });
      setSuccess(`Option « ${res.code} » ajoutée à la liste.`);
      setNewLookup({ code: '', label: '', description: '', sortOrder: '50' });
      await loadAll();
    } catch (err: any) {
      setError(err.message);
    }
  }

  async function handleSaveLookupEdit(id: string) {
    resetAlerts();
    try {
      await apiFetch(`/api/settings/lookups/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ label: editingLookupLabel, sortOrder: Number(editingLookupOrder) || 10 }),
      });
      setEditingLookupId(null);
      setSuccess('Option mise à jour.');
      await loadAll();
    } catch (err: any) {
      setError(err.message);
    }
  }

  async function handleToggleLookup(opt: LookupOption) {
    resetAlerts();
    try {
      await apiFetch(`/api/settings/lookups/${opt.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !opt.is_active }),
      });
      await loadAll();
    } catch (err: any) {
      setError(err.message);
    }
  }

  async function handleAddCategory(e: React.FormEvent) {
    e.preventDefault();
    resetAlerts();
    try {
      await apiFetch('/api/settings/categories', {
        method: 'POST',
        body: JSON.stringify({ ...newCategory, maxWeightKg: Number(newCategory.maxWeightKg) }),
      });
      setSuccess(`Catégorie ${newCategory.name} ajoutée.`);
      setNewCategory({ code: '', name: '', description: '', maxWeightKg: '50', requiresFragileHandling: false });
      await loadAll();
    } catch (err: any) {
      setError(err.message);
    }
  }

  async function handleToggleCategory(id: string, isActive: boolean) {
    resetAlerts();
    try {
      await apiFetch(`/api/settings/categories/${id}`, { method: 'PATCH', body: JSON.stringify({ isActive }) });
      await loadAll();
    } catch (err: any) {
      setError(err.message);
    }
  }

  async function handleAddServiceType(e: React.FormEvent) {
    e.preventDefault();
    resetAlerts();
    try {
      await apiFetch('/api/settings/service-types', {
        method: 'POST',
        body: JSON.stringify({ ...newServiceType, estimatedHours: Number(newServiceType.estimatedHours) || 24 }),
      });
      setSuccess(`Service « ${newServiceType.name} » ajouté.`);
      setNewServiceType({ code: '', name: '', description: '', estimatedHours: '24' });
      await loadAll();
    } catch (err: any) {
      setError(err.message);
    }
  }

  async function handleToggleServiceType(id: string, isActive: boolean) {
    resetAlerts();
    try {
      await apiFetch(`/api/settings/service-types/${id}`, { method: 'PATCH', body: JSON.stringify({ isActive }) });
      await loadAll();
    } catch (err: any) {
      setError(err.message);
    }
  }

  async function handleAddCity(e: React.FormEvent) {
    e.preventDefault();
    resetAlerts();
    try {
      await apiFetch('/api/settings/cities', { method: 'POST', body: JSON.stringify(newCity) });
      setSuccess(`Ville « ${newCity.name} » ajoutée.`);
      setNewCity({ code: '', name: '' });
      await loadAll();
    } catch (err: any) {
      setError(err.message);
    }
  }

  async function handleToggleCity(id: string, isActive: boolean) {
    resetAlerts();
    try {
      await apiFetch(`/api/settings/cities/${id}`, { method: 'PATCH', body: JSON.stringify({ isActive }) });
      await loadAll();
    } catch (err: any) {
      setError(err.message);
    }
  }

  async function handleAddPartner(e: React.FormEvent) {
    e.preventDefault();
    resetAlerts();
    try {
      await apiFetch('/api/settings/partners', { method: 'POST', body: JSON.stringify(newPartner) });
      setSuccess(`Transporteur « ${newPartner.name} » ajouté.`);
      setNewPartner(prev => ({ ...prev, code: '', name: '', contactName: '', phone: '', email: '', citiesCovered: '' }));
      await loadAll();
    } catch (err: any) {
      setError(err.message);
    }
  }

  async function handleTogglePartner(id: string, isActive: boolean) {
    resetAlerts();
    try {
      await apiFetch(`/api/settings/partners/${id}`, { method: 'PATCH', body: JSON.stringify({ isActive }) });
      await loadAll();
    } catch (err: any) {
      setError(err.message);
    }
  }

  // ---------------- Roles & Menus ----------------
  function startNewRole() {
    setEditingRoleId(null);
    setRoleForm({ code: '', name: '', description: '', menuKeys: ['dashboard', 'packages'], permissionIds: [] });
  }

  function startEditRole(role: any) {
    setEditingRoleId(role.id);
    setRoleForm({
      code: role.code,
      name: role.name,
      description: role.description || '',
      menuKeys: [...(role.menu_keys || [])],
      permissionIds: [...(role.permission_ids || [])],
    });
  }

  function toggleRoleMenu(menuKey: string) {
    setRoleForm(prev => ({
      ...prev,
      menuKeys: prev.menuKeys.includes(menuKey)
        ? prev.menuKeys.filter(k => k !== menuKey)
        : [...prev.menuKeys, menuKey],
    }));
  }

  function toggleRolePermission(permId: string) {
    setRoleForm(prev => ({
      ...prev,
      permissionIds: prev.permissionIds.includes(permId)
        ? prev.permissionIds.filter(p => p !== permId)
        : [...prev.permissionIds, permId],
    }));
  }

  async function handleSaveRole(e: React.FormEvent) {
    e.preventDefault();
    resetAlerts();
    try {
      if (editingRoleId) {
        await apiFetch(`/api/settings/roles/${editingRoleId}`, {
          method: 'PATCH',
          body: JSON.stringify({
            name: roleForm.name,
            description: roleForm.description,
            menuKeys: roleForm.menuKeys,
            permissionIds: roleForm.permissionIds,
          }),
        });
        setSuccess(`Fonction « ${roleForm.name} » et ses menus mis à jour.`);
      } else {
        await apiFetch('/api/settings/roles', {
          method: 'POST',
          body: JSON.stringify(roleForm),
        });
        setSuccess(`Fonction « ${roleForm.name} » créée avec succès.`);
      }
      startNewRole();
      await loadAll();
      await onUserRefresh?.();
    } catch (err: any) {
      setError(err.message);
    }
  }

  async function handleToggleRoleActive(role: any) {
    resetAlerts();
    try {
      await apiFetch(`/api/settings/roles/${role.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !role.is_active }),
      });
      setSuccess(
        role.is_active
          ? `Fonction « ${role.name} » désactivée (les sessions rattachées ont été déconnectées).`
          : `Fonction « ${role.name} » réactivée.`
      );
      await loadAll();
      await onUserRefresh?.();
    } catch (err: any) {
      setError(err.message);
    }
  }

  // ---------------- Users & Forced Disconnection ----------------
  function startNewUser() {
    setEditingUserId(null);
    setUserForm({
      email: '',
      firstName: '',
      lastName: '',
      phone: '+225 07 ',
      password: '',
      accountType: 'INTERNAL',
      roleIds: settings?.roles?.[0]?.id ? [settings.roles[0].id] : [],
      agencyIds: settings?.agencies?.[0]?.id ? [settings.agencies[0].id] : [],
      partnerId: '',
      customerId: '',
      isActive: true,
      customMenus: {},
    });
  }

  function startEditUser(u: any) {
    const overrides: Record<string, 'inherit' | 'allow' | 'deny'> = {};
    if (Array.isArray(u.menu_overrides)) {
      for (const ov of u.menu_overrides) {
        overrides[ov.menu_key] = ov.is_allowed ? 'allow' : 'deny';
      }
    }
    setEditingUserId(u.id);
    setUserForm({
      email: u.email,
      firstName: u.first_name,
      lastName: u.last_name,
      phone: u.phone || '',
      password: '',
      accountType: u.account_type || 'INTERNAL',
      roleIds: [...(u.role_ids || [])],
      agencyIds: [...(u.agency_ids || [])],
      partnerId: u.partner_id || '',
      customerId: u.customer_id || '',
      isActive: Boolean(u.is_active),
      customMenus: overrides,
    });
  }

  function toggleUserRole(rId: string) {
    setUserForm(prev => ({
      ...prev,
      roleIds: prev.roleIds.includes(rId) ? prev.roleIds.filter(x => x !== rId) : [...prev.roleIds, rId],
    }));
  }

  function toggleUserAgency(aId: string) {
    setUserForm(prev => ({
      ...prev,
      agencyIds: prev.agencyIds.includes(aId) ? prev.agencyIds.filter(x => x !== aId) : [...prev.agencyIds, aId],
    }));
  }

  async function handleSaveUser(e: React.FormEvent) {
    e.preventDefault();
    resetAlerts();
    try {
      const cleanedOverrides: Record<string, string> = {};
      for (const [k, v] of Object.entries(userForm.customMenus)) {
        if (v === 'allow' || v === 'deny') cleanedOverrides[k] = v;
      }

      if (editingUserId) {
        await apiFetch(`/api/settings/users/${editingUserId}`, {
          method: 'PATCH',
          body: JSON.stringify({
            firstName: userForm.firstName,
            lastName: userForm.lastName,
            phone: userForm.phone,
            accountType: userForm.accountType,
            roleIds: userForm.roleIds,
            agencyIds: userForm.accountType === 'INTERNAL' ? userForm.agencyIds : [],
            partnerId: userForm.accountType === 'PARTNER' ? userForm.partnerId || null : null,
            customerId: userForm.accountType === 'CUSTOMER' ? userForm.customerId || null : null,
            isActive: userForm.isActive,
            password: userForm.password.trim() || undefined,
            customMenus: cleanedOverrides,
          }),
        });
        setSuccess(`Compte de ${userForm.firstName} ${userForm.lastName} mis à jour.`);
      } else {
        await apiFetch('/api/settings/users', {
          method: 'POST',
          body: JSON.stringify({
            email: userForm.email,
            firstName: userForm.firstName,
            lastName: userForm.lastName,
            phone: userForm.phone,
            password: userForm.password,
            accountType: userForm.accountType,
            roleIds: userForm.roleIds,
            agencyIds: userForm.accountType === 'INTERNAL' ? userForm.agencyIds : [],
            partnerId: userForm.accountType === 'PARTNER' ? userForm.partnerId || null : null,
            customerId: userForm.accountType === 'CUSTOMER' ? userForm.customerId || null : null,
            customMenus: cleanedOverrides,
          }),
        });
        setSuccess(`Compte utilisateur ${userForm.email} créé et activé.`);
      }
      startNewUser();
      await loadAll();
      await onUserRefresh?.();
    } catch (err: any) {
      setError(err.message);
    }
  }

  async function handleDisconnectUser(u: any, deactivate: boolean) {
    resetAlerts();
    try {
      const res = await apiFetch<{ message: string }>(`/api/settings/users/${u.id}/disconnect`, {
        method: 'POST',
        body: JSON.stringify({
          deactivate,
          reason: deactivate
            ? "Compte désactivé par l'administration (départ des effectifs)."
            : 'Session révoquée immédiatement par un administrateur.',
        }),
      });
      setSuccess(
        deactivate
          ? `${u.first_name} ${u.last_name} a été désactivé(e) et déconnecté(e) immédiatement.`
          : res.message
      );
      await loadAll();
    } catch (err: any) {
      setError(err.message);
    }
  }

  async function handleReactivateUser(u: any) {
    resetAlerts();
    try {
      await apiFetch(`/api/settings/users/${u.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: true }),
      });
      setSuccess(`${u.first_name} ${u.last_name} réactivé(e).`);
      await loadAll();
    } catch (err: any) {
      setError(err.message);
    }
  }

  // ---------------- Agencies ----------------
  async function handleAddAgency(e: React.FormEvent) {
    e.preventDefault();
    resetAlerts();
    try {
      await apiFetch('/api/settings/agencies', { method: 'POST', body: JSON.stringify(newAgency) });
      setSuccess(`Agence « ${newAgency.name} » et son entrepôt principal créés.`);
      setNewAgency({ code: '', name: '', cityId: catalog?.cities[0]?.id || 'city-abj', address: '', phone: '', email: '', isHub: false });
      await loadAll();
    } catch (err: any) {
      setError(err.message);
    }
  }

  async function handleToggleAgency(id: string, isActive: boolean) {
    resetAlerts();
    try {
      await apiFetch(`/api/settings/agencies/${id}`, { method: 'PATCH', body: JSON.stringify({ isActive }) });
      await loadAll();
    } catch (err: any) {
      setError(err.message);
    }
  }

  // Derived lists
  const customerTypeOpts = getLookupOptions(catalog, 'customer_type', [
    { code: 'INDIVIDUAL', label: 'Particulier' },
    { code: 'BUSINESS', label: 'Professionnel / Entreprise' },
  ]);
  const paymentTermsOpts = getLookupOptions(catalog, 'payment_terms', [
    { code: 'PREPAID', label: 'Avant expédition' },
    { code: 'POSTPAID', label: 'Après livraison (contrat)' },
  ]);
  const claimTypeOpts = getLookupOptions(catalog, 'claim_type', [
    { code: 'DELAY', label: "Retard d'acheminement" },
    { code: 'DAMAGE', label: 'Colis endommagé' },
    { code: 'LOSS', label: 'Perte / Égarement' },
    { code: 'BILLING', label: 'Facturation' },
    { code: 'OTHER', label: 'Autre' },
  ]);
  const partnerTypeOpts = getLookupOptions(catalog, 'partner_type', [
    { code: 'CARRIER', label: 'Transporteur externe' },
    { code: 'INTERNAL_FLEET', label: 'Flotte interne' },
  ]);
  const accountTypeOpts = getLookupOptions(catalog, 'account_type', [
    { code: 'INTERNAL', label: 'Agent / Personnel interne' },
    { code: 'PARTNER', label: 'Partenaire transport' },
    { code: 'CUSTOMER', label: 'Client portail' },
  ]);

  const currentLookups: LookupOption[] = (settings?.lookups || []).filter(
    (item: LookupOption) => item.list_key === activeListKey
  );

  const navTabs: { key: SubTabKey; label: string; adminOnly?: boolean }[] = [
    { key: 'lists', label: 'Listes déroulantes', adminOnly: true },
    { key: 'roles', label: 'Fonctions & Menus', adminOnly: true },
    { key: 'users', label: 'Utilisateurs & Sessions', adminOnly: true },
    { key: 'agencies', label: 'Agences', adminOnly: true },
    { key: 'customers', label: 'Clients' },
    { key: 'claims', label: 'Réclamations' },
    { key: 'audit', label: "Journal d'audit", adminOnly: true },
  ];

  const visibleTabs = navTabs.filter(t => !t.adminOnly || canAdmin);

  return (
    <div className="space-y-6">
      <ModuleInfoBanner
        imageSrc={APP_IMAGES.adminControl}
        imageAlt="Équipe de pilotage des opérations et paramètres IvoireFret à Abidjan"
        imageLabel="Gouvernance · Paramétrage & Contrôle des accès"
        fallbackKind="admin"
        kicker="À titre informatif · Administration & Paramétrage"
        title="Paramétrage complet des listes, fonctions, menus et sessions"
        description="Personnalisez toutes les listes déroulantes du logiciel, créez les fonctions métier avec leurs menus attribués et révoquez à distance l'accès d'un collaborateur parti."
        highlights={[
          'Listes déroulantes modifiables à chaud',
          'Menus dynamiques par fonction et utilisateur',
          'Déconnexion immédiate et journal d’audit',
        ]}
        accent="indigo"
      />
      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-lg self-start">
        {visibleTabs.map(tab => (
          <button
            key={tab.key}
            type="button"
            onClick={() => {
              resetAlerts();
              setSubTab(tab.key);
            }}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              subTab === tab.key ? 'bg-orange-600 text-white shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {error && <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">{error}</div>}
      {success && <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-800">{success}</div>}

      {/* ============================================================ */}
      {/* TAB 1: CONFIGURABLE DROPDOWNS & REFERENCE CATALOGS            */}
      {/* ============================================================ */}
      {subTab === 'lists' && canAdmin && settings && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left selector of all dropdown lists + reference tables */}
          <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-4 space-y-4">
            <div>
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-orange-700 px-2 mb-2">
                <SlidersHorizontal className="w-3.5 h-3.5 text-orange-600" />
                Listes de choix dynamiques
              </div>
              <div className="space-y-1">
                {LOOKUP_LIST_METADATA.map(meta => {
                  const count = (settings.lookups || []).filter((l: LookupOption) => l.list_key === meta.key && l.is_active).length;
                  const active = activeListKey === meta.key;
                  return (
                    <button
                      key={meta.key}
                      type="button"
                      onClick={() => {
                        setActiveListKey(meta.key);
                        setEditingLookupId(null);
                      }}
                      className={`w-full text-left px-3 py-2 rounded-lg text-xs transition-colors flex items-center justify-between cursor-pointer ${
                        active ? 'bg-orange-600 text-white shadow-sm' : 'text-slate-700 hover:bg-orange-50/70'
                      }`}
                    >
                      <span className="font-medium truncate pr-2">{meta.label}</span>
                      <span className={`font-mono tabular-nums shrink-0 ${active ? 'text-orange-100' : 'text-slate-400'}`}>
                        {count}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="pt-3 border-t border-slate-200">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-emerald-700 px-2 mb-2">
                <ListChecks className="w-3.5 h-3.5 text-emerald-700" />
                Référentiels métier
              </div>
              <div className="space-y-1">
                {[
                  { key: '__categories', label: 'Catégories de colis', count: settings.categories?.length || 0 },
                  { key: '__services', label: 'Types de services', count: settings.serviceTypes?.length || 0 },
                  { key: '__cities', label: 'Villes desservies', count: settings.cities?.length || 0 },
                  { key: '__partners', label: 'Partenaires & Flotte', count: settings.partners?.length || 0 },
                ].map(ref => {
                  const active = activeListKey === ref.key;
                  return (
                    <button
                      key={ref.key}
                      type="button"
                      onClick={() => setActiveListKey(ref.key)}
                      className={`w-full text-left px-3 py-2 rounded-lg text-xs transition-colors flex items-center justify-between cursor-pointer ${
                        active ? 'bg-emerald-700 text-white shadow-sm' : 'text-slate-700 hover:bg-emerald-50/70'
                      }`}
                    >
                      <span className="font-medium">{ref.label}</span>
                      <span className={`font-mono tabular-nums ${active ? 'text-emerald-100' : 'text-slate-400'}`}>{ref.count}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Right editor panel */}
          <div className="lg:col-span-8 space-y-6">
            {!activeListKey.startsWith('__') && (
              <>
                <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
                    <div>
                      <h2 className="text-sm font-bold text-slate-900">
                        {LOOKUP_LIST_METADATA.find(m => m.key === activeListKey)?.label || activeListKey}
                      </h2>
                      <p className="text-xs text-slate-500">
                        {LOOKUP_LIST_METADATA.find(m => m.key === activeListKey)?.hint} · Clé : <span className="font-mono">{activeListKey}</span>
                      </p>
                    </div>
                    <span className="text-xs font-mono text-slate-500">{currentLookups.length} option(s)</span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm text-left">
                      <thead className="text-xs text-slate-500 border-b border-slate-200 bg-slate-50">
                        <tr>
                          <th className="py-2.5 px-6 font-medium">Ordre</th>
                          <th className="py-2.5 px-4 font-medium">Code</th>
                          <th className="py-2.5 px-4 font-medium">Libellé affiché</th>
                          <th className="py-2.5 px-4 font-medium">État</th>
                          <th className="py-2.5 px-6 font-medium text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {currentLookups.map(opt => (
                          <tr key={opt.id}>
                            <td className="py-3 px-6 font-mono tabular-nums text-xs text-slate-500">
                              {editingLookupId === opt.id ? (
                                <input
                                  type="number"
                                  value={editingLookupOrder}
                                  onChange={e => setEditingLookupOrder(e.target.value)}
                                  className="w-16 px-2 py-1 text-xs font-mono border border-slate-300 rounded"
                                />
                              ) : (
                                opt.sort_order
                              )}
                            </td>
                            <td className="py-3 px-4 font-mono text-xs font-semibold text-slate-900">{opt.code}</td>
                            <td className="py-3 px-4">
                              {editingLookupId === opt.id ? (
                                <input
                                  type="text"
                                  value={editingLookupLabel}
                                  onChange={e => setEditingLookupLabel(e.target.value)}
                                  className="w-full px-2.5 py-1 text-sm border border-slate-300 rounded"
                                />
                              ) : (
                                <div>
                                  <div className="font-medium text-slate-900">{opt.label}</div>
                                  {opt.description && <div className="text-xs text-slate-500">{opt.description}</div>}
                                </div>
                              )}
                            </td>
                            <td className={`py-3 px-4 text-xs font-medium ${opt.is_active ? 'text-emerald-700' : 'text-slate-400'}`}>
                              {opt.is_active ? 'Active' : 'Désactivée'}
                            </td>
                            <td className="py-3 px-6 text-right space-x-3 whitespace-nowrap">
                              {editingLookupId === opt.id ? (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => handleSaveLookupEdit(opt.id)}
                                    className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 hover:text-emerald-900 cursor-pointer"
                                  >
                                    <Check className="w-3.5 h-3.5" /> Valider
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setEditingLookupId(null)}
                                    className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-800 cursor-pointer"
                                  >
                                    <X className="w-3.5 h-3.5" /> Annuler
                                  </button>
                                </>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingLookupId(opt.id);
                                      setEditingLookupLabel(opt.label);
                                      setEditingLookupOrder(String(opt.sort_order));
                                    }}
                                    className="text-xs text-sky-700 hover:text-sky-900 underline cursor-pointer"
                                  >
                                    Renommer
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleToggleLookup(opt)}
                                    className="text-xs text-orange-700 hover:text-orange-900 underline cursor-pointer"
                                  >
                                    {opt.is_active ? 'Désactiver' : 'Activer'}
                                  </button>
                                </>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <form onSubmit={handleAddLookup} className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
                  <h3 className="text-sm font-bold text-slate-900">Ajouter une nouvelle option à cette liste déroulante</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                    <div className="sm:col-span-3">
                      <label className="block text-xs text-slate-600 mb-1">Code technique</label>
                      <input
                        required
                        type="text"
                        value={newLookup.code}
                        onChange={e => setNewLookup({ ...newLookup, code: e.target.value })}
                        placeholder="Ex: EXPRESS_RELAIS"
                        className="w-full px-3 py-1.5 text-sm font-mono bg-white border border-slate-300 rounded-lg"
                      />
                    </div>
                    <div className="sm:col-span-5">
                      <label className="block text-xs text-slate-600 mb-1">Libellé affiché aux utilisateurs</label>
                      <input
                        required
                        type="text"
                        value={newLookup.label}
                        onChange={e => setNewLookup({ ...newLookup, label: e.target.value })}
                        placeholder="Ex: Retrait Point Relais Partenaire"
                        className="w-full px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-xs text-slate-600 mb-1">Ordre</label>
                      <input
                        type="number"
                        value={newLookup.sortOrder}
                        onChange={e => setNewLookup({ ...newLookup, sortOrder: e.target.value })}
                        className="w-full px-3 py-1.5 text-sm font-mono bg-white border border-slate-300 rounded-lg"
                      />
                    </div>
                    <div className="sm:col-span-2 flex items-end">
                      <button
                        type="submit"
                        className="w-full py-1.5 px-3 text-sm font-medium text-white bg-orange-600 hover:bg-orange-700 rounded-lg cursor-pointer whitespace-nowrap transition-colors"
                      >
                        Ajouter
                      </button>
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs text-slate-600 mb-1">Note / Description (optionnel)</label>
                    <input
                      type="text"
                      value={newLookup.description}
                      onChange={e => setNewLookup({ ...newLookup, description: e.target.value })}
                      className="w-full px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg"
                    />
                  </div>
                </form>
              </>
            )}

            {/* Package Categories Reference */}
            {activeListKey === '__categories' && (
              <>
                <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-6 py-4 border-b border-slate-200">
                    <h2 className="text-sm font-bold text-slate-900">Catégories de colis paramétrables</h2>
                  </div>
                  <table className="w-full text-sm text-left">
                    <thead className="text-xs text-slate-500 border-b border-slate-200 bg-slate-50">
                      <tr>
                        <th className="py-2.5 px-6 font-medium">Code</th>
                        <th className="py-2.5 px-4 font-medium">Nom</th>
                        <th className="py-2.5 px-4 font-medium text-right">Poids max</th>
                        <th className="py-2.5 px-4 font-medium">État</th>
                        <th className="py-2.5 px-6 font-medium text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {settings.categories.map((cat: any) => (
                        <tr key={cat.id}>
                          <td className="py-3 px-6 font-mono font-semibold text-slate-900">{cat.code}</td>
                          <td className="py-3 px-4">
                            <div className="font-medium text-slate-900">{cat.name}</div>
                            <div className="text-xs text-slate-500">{cat.description}</div>
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums">{cat.max_weight_kg} kg</td>
                          <td className={`py-3 px-4 text-xs font-medium ${cat.is_active ? 'text-emerald-700' : 'text-slate-400'}`}>
                            {cat.is_active ? 'Active' : 'Désactivée'}
                          </td>
                          <td className="py-3 px-6 text-right">
                            <button
                              type="button"
                              onClick={() => handleToggleCategory(cat.id, !cat.is_active)}
                              className="text-xs underline text-slate-700 hover:text-slate-900 cursor-pointer"
                            >
                              {cat.is_active ? 'Désactiver' : 'Activer'}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <form onSubmit={handleAddCategory} className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
                  <h3 className="text-sm font-bold text-slate-900">Nouvelle catégorie de colis</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <input
                      required
                      type="text"
                      value={newCategory.code}
                      onChange={e => setNewCategory({ ...newCategory, code: e.target.value })}
                      placeholder="Code (ex: PHARMA)"
                      className="px-3 py-1.5 text-sm font-mono bg-white border border-slate-300 rounded-lg"
                    />
                    <input
                      required
                      type="text"
                      value={newCategory.name}
                      onChange={e => setNewCategory({ ...newCategory, name: e.target.value })}
                      placeholder="Libellé"
                      className="px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg"
                    />
                    <input
                      type="number"
                      min="1"
                      value={newCategory.maxWeightKg}
                      onChange={e => setNewCategory({ ...newCategory, maxWeightKg: e.target.value })}
                      placeholder="Poids max (kg)"
                      className="px-3 py-1.5 text-sm font-mono bg-white border border-slate-300 rounded-lg"
                    />
                  </div>
                  <input
                    type="text"
                    value={newCategory.description}
                    onChange={e => setNewCategory({ ...newCategory, description: e.target.value })}
                    placeholder="Description (optionnelle, ex: Produits thermosensibles)"
                    className="w-full px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg"
                  />
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={newCategory.requiresFragileHandling}
                        onChange={e => setNewCategory({ ...newCategory, requiresFragileHandling: e.target.checked })}
                      />
                      Manipulation fragile obligatoire
                    </label>
                    <button type="submit" className="px-4 py-1.5 text-sm font-medium text-white bg-orange-600 hover:bg-orange-700 rounded-lg cursor-pointer transition-colors">
                      Créer la catégorie
                    </button>
                  </div>
                </form>
              </>
            )}

            {/* Service Types Reference */}
            {activeListKey === '__services' && (
              <>
                <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-6 py-4 border-b border-slate-200">
                    <h2 className="text-sm font-bold text-slate-900">Niveaux de service configurables</h2>
                  </div>
                  <table className="w-full text-sm text-left">
                    <thead className="text-xs text-slate-500 border-b border-slate-200 bg-slate-50">
                      <tr>
                        <th className="py-2.5 px-6 font-medium">Code</th>
                        <th className="py-2.5 px-4 font-medium">Service</th>
                        <th className="py-2.5 px-4 font-medium text-right">Délai estimé</th>
                        <th className="py-2.5 px-4 font-medium">État</th>
                        <th className="py-2.5 px-6 font-medium text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {settings.serviceTypes.map((st: any) => (
                        <tr key={st.id}>
                          <td className="py-3 px-6 font-mono font-semibold text-slate-900">{st.code}</td>
                          <td className="py-3 px-4">
                            <div className="font-medium text-slate-900">{st.name}</div>
                            <div className="text-xs text-slate-500">{st.description}</div>
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums">{st.estimated_hours} h</td>
                          <td className={`py-3 px-4 text-xs font-medium ${st.is_active ? 'text-emerald-700' : 'text-slate-400'}`}>
                            {st.is_active ? 'Actif' : 'Désactivé'}
                          </td>
                          <td className="py-3 px-6 text-right">
                            <button
                              type="button"
                              onClick={() => handleToggleServiceType(st.id, !st.is_active)}
                              className="text-xs underline text-slate-700 hover:text-slate-900 cursor-pointer"
                            >
                              {st.is_active ? 'Désactiver' : 'Activer'}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <form onSubmit={handleAddServiceType} className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
                  <h3 className="text-sm font-bold text-slate-900">Ajouter un type de service</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <input
                      required
                      type="text"
                      value={newServiceType.code}
                      onChange={e => setNewServiceType({ ...newServiceType, code: e.target.value })}
                      placeholder="Code (ex: SAME_DAY)"
                      className="px-3 py-1.5 text-sm font-mono bg-white border border-slate-300 rounded-lg"
                    />
                    <input
                      required
                      type="text"
                      value={newServiceType.name}
                      onChange={e => setNewServiceType({ ...newServiceType, name: e.target.value })}
                      placeholder="Nom (ex: Chrono Jour Même)"
                      className="px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg"
                    />
                    <input
                      type="number"
                      min="1"
                      value={newServiceType.estimatedHours}
                      onChange={e => setNewServiceType({ ...newServiceType, estimatedHours: e.target.value })}
                      placeholder="Heures estimées"
                      className="px-3 py-1.5 text-sm font-mono bg-white border border-slate-300 rounded-lg"
                    />
                  </div>
                  <input
                    type="text"
                    value={newServiceType.description}
                    onChange={e => setNewServiceType({ ...newServiceType, description: e.target.value })}
                    placeholder="Description du niveau de service (optionnelle)"
                    className="w-full px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg"
                  />
                  <div className="flex justify-end">
                    <button type="submit" className="px-4 py-1.5 text-sm font-medium text-white bg-orange-600 hover:bg-orange-700 rounded-lg cursor-pointer transition-colors">
                      Créer le service
                    </button>
                  </div>
                </form>
              </>
            )}

            {/* Cities Reference */}
            {activeListKey === '__cities' && (
              <>
                <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-6 py-4 border-b border-slate-200">
                    <h2 className="text-sm font-bold text-slate-900">Villes du réseau ({settings.cities.length})</h2>
                  </div>
                  <table className="w-full text-sm text-left">
                    <thead className="text-xs text-slate-500 border-b border-slate-200 bg-slate-50">
                      <tr>
                        <th className="py-2.5 px-6 font-medium">Code</th>
                        <th className="py-2.5 px-4 font-medium">Ville</th>
                        <th className="py-2.5 px-4 font-medium">État</th>
                        <th className="py-2.5 px-6 font-medium text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {settings.cities.map((c: any) => (
                        <tr key={c.id}>
                          <td className="py-3 px-6 font-mono font-semibold text-slate-900">{c.code}</td>
                          <td className="py-3 px-4 font-medium text-slate-900">{c.name}</td>
                          <td className={`py-3 px-4 text-xs font-medium ${c.is_active ? 'text-emerald-700' : 'text-slate-400'}`}>
                            {c.is_active ? 'Active' : 'Désactivée'}
                          </td>
                          <td className="py-3 px-6 text-right">
                            <button
                              type="button"
                              onClick={() => handleToggleCity(c.id, !c.is_active)}
                              className="text-xs underline text-slate-700 hover:text-slate-900 cursor-pointer"
                            >
                              {c.is_active ? 'Désactiver' : 'Activer'}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <form onSubmit={handleAddCity} className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
                  <h3 className="text-sm font-bold text-slate-900">Ajouter une ville desservie</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <input
                      required
                      type="text"
                      value={newCity.code}
                      onChange={e => setNewCity({ ...newCity, code: e.target.value })}
                      placeholder="Code (ex: KOR)"
                      className="px-3 py-1.5 text-sm font-mono bg-white border border-slate-300 rounded-lg"
                    />
                    <input
                      required
                      type="text"
                      value={newCity.name}
                      onChange={e => setNewCity({ ...newCity, name: e.target.value })}
                      placeholder="Nom (ex: Korhogo)"
                      className="px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg"
                    />
                    <button type="submit" className="px-4 py-1.5 text-sm font-medium text-white bg-orange-600 hover:bg-orange-700 rounded-lg cursor-pointer transition-colors">
                      Ajouter la ville
                    </button>
                  </div>
                </form>
              </>
            )}

            {/* Partners Reference */}
            {activeListKey === '__partners' && (
              <>
                <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-6 py-4 border-b border-slate-200">
                    <h2 className="text-sm font-bold text-slate-900">Partenaires & Flotte ({settings.partners.length})</h2>
                  </div>
                  <table className="w-full text-sm text-left">
                    <thead className="text-xs text-slate-500 border-b border-slate-200 bg-slate-50">
                      <tr>
                        <th className="py-2.5 px-6 font-medium">Code</th>
                        <th className="py-2.5 px-4 font-medium">Transporteur</th>
                        <th className="py-2.5 px-4 font-medium">Type</th>
                        <th className="py-2.5 px-4 font-medium">État</th>
                        <th className="py-2.5 px-6 font-medium text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {settings.partners.map((p: any) => (
                        <tr key={p.id}>
                          <td className="py-3 px-6 font-mono font-semibold text-slate-900">{p.code}</td>
                          <td className="py-3 px-4">
                            <div className="font-medium text-slate-900">{p.name}</div>
                            <div className="text-xs text-slate-500">{p.contact_name} · {p.phone}</div>
                          </td>
                          <td className="py-3 px-4 text-xs text-slate-600">{lookupLabel(catalog, 'partner_type', p.partner_type)}</td>
                          <td className={`py-3 px-4 text-xs font-medium ${p.is_active ? 'text-emerald-700' : 'text-slate-400'}`}>
                            {p.is_active ? 'Actif' : 'Désactivé'}
                          </td>
                          <td className="py-3 px-6 text-right">
                            <button
                              type="button"
                              onClick={() => handleTogglePartner(p.id, !p.is_active)}
                              className="text-xs underline text-slate-700 hover:text-slate-900 cursor-pointer"
                            >
                              {p.is_active ? 'Désactiver' : 'Activer'}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <form onSubmit={handleAddPartner} className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
                  <h3 className="text-sm font-bold text-slate-900">Ajouter un partenaire transport</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <input
                      required
                      type="text"
                      value={newPartner.code}
                      onChange={e => setNewPartner({ ...newPartner, code: e.target.value })}
                      placeholder="Code (ex: AVS)"
                      className="px-3 py-1.5 text-sm font-mono bg-white border border-slate-300 rounded-lg"
                    />
                    <input
                      required
                      type="text"
                      value={newPartner.name}
                      onChange={e => setNewPartner({ ...newPartner, name: e.target.value })}
                      placeholder="Nom société"
                      className="px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg"
                    />
                    <select
                      value={newPartner.partnerType}
                      onChange={e => setNewPartner({ ...newPartner, partnerType: e.target.value })}
                      className="px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg"
                    >
                      {partnerTypeOpts.map(opt => (
                        <option key={opt.code} value={opt.code}>{opt.label}</option>
                      ))}
                    </select>
                    <input
                      required
                      type="text"
                      value={newPartner.contactName}
                      onChange={e => setNewPartner({ ...newPartner, contactName: e.target.value })}
                      placeholder="Responsable"
                      className="px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg"
                    />
                    <input
                      required
                      type="text"
                      value={newPartner.phone}
                      onChange={e => setNewPartner({ ...newPartner, phone: e.target.value })}
                      placeholder="Téléphone"
                      className="px-3 py-1.5 text-sm font-mono bg-white border border-slate-300 rounded-lg"
                    />
                    <input
                      type="text"
                      value={newPartner.citiesCovered}
                      onChange={e => setNewPartner({ ...newPartner, citiesCovered: e.target.value })}
                      placeholder="Axes couverts"
                      className="px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div className="flex justify-end">
                    <button type="submit" className="px-4 py-1.5 text-sm font-medium text-white bg-orange-600 hover:bg-orange-700 rounded-lg cursor-pointer transition-colors">
                      Créer le partenaire
                    </button>
                  </div>
                </form>
              </>
            )}
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* TAB 2: FUNCTIONS (ROLES) & ASSIGNED MENUS                     */}
      {/* ============================================================ */}
      {subTab === 'roles' && canAdmin && settings && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 bg-indigo-50/40 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-bold text-slate-900">Fonctions système & Menus attribués ({settings.roles.length})</h2>
                <p className="text-xs text-slate-500">Chaque fonction contrôle exactement les menus affichés dans la barre latérale.</p>
              </div>
              <button
                type="button"
                onClick={startNewRole}
                className="px-3 py-1.5 text-xs font-medium text-indigo-700 bg-indigo-50/70 border border-indigo-200 rounded-lg hover:bg-indigo-100 cursor-pointer whitespace-nowrap shrink-0 transition-colors"
              >
                + Nouvelle fonction
              </button>
            </div>
            <div className="divide-y divide-slate-100">
              {settings.roles.map((r: any) => (
                <div key={r.id} className="p-5 space-y-2">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-sm text-slate-900">{r.name}</span>
                        <span className="font-mono text-xs text-indigo-700">{r.code}</span>
                        <span className={`text-xs font-medium ${r.is_active ? 'text-emerald-700' : 'text-slate-400'}`}>
                          · {r.is_active ? 'Active' : 'Désactivée'}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 mt-0.5">{r.description || 'Fonction personnalisée'}</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => startEditRole(r)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-indigo-700 bg-indigo-50/60 border border-indigo-200 rounded-lg hover:bg-indigo-100 cursor-pointer"
                      >
                        <Edit3 className="w-3 h-3" /> Configurer
                      </button>
                      {r.code !== 'ADMIN' && (
                        <button
                          type="button"
                          onClick={() => handleToggleRoleActive(r)}
                          className="px-2.5 py-1 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                        >
                          {r.is_active ? 'Désactiver' : 'Activer'}
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="text-xs text-slate-600 font-mono">
                    {r.user_count} utilisateur(s) · {r.menu_keys?.length || 0} menu(s) ({(r.menu_keys || []).join(', ') || 'aucun'}) · {r.permission_ids?.length || 0} permission(s)
                  </div>
                </div>
              ))}
            </div>
          </div>

          <form onSubmit={handleSaveRole} className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Shield className="w-4 h-4 text-indigo-600" />
                <h3 className="text-sm font-bold text-slate-900">
                  {editingRoleId ? `Modifier : ${roleForm.name}` : 'Créer une fonction'}
                </h3>
              </div>
              {editingRoleId && (
                <button type="button" onClick={startNewRole} className="text-xs text-slate-500 underline cursor-pointer">
                  Annuler édition
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-600 mb-1">Code fonction</label>
                <input
                  required
                  disabled={Boolean(editingRoleId)}
                  type="text"
                  value={roleForm.code}
                  onChange={e => setRoleForm({ ...roleForm, code: e.target.value })}
                  placeholder="Ex: SUPERVISEUR_HUB"
                  className="w-full px-3 py-1.5 text-sm font-mono bg-white border border-slate-300 rounded-lg disabled:bg-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-600 mb-1">Intitulé de fonction</label>
                <input
                  required
                  type="text"
                  value={roleForm.name}
                  onChange={e => setRoleForm({ ...roleForm, name: e.target.value })}
                  placeholder="Ex: Superviseur Hub"
                  className="w-full px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs text-slate-600 mb-1">Description</label>
              <input
                type="text"
                value={roleForm.description}
                onChange={e => setRoleForm({ ...roleForm, description: e.target.value })}
                className="w-full px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-800 mb-2">
                Menus visibles dans la barre latérale ({roleForm.menuKeys.length}/{settings.appMenus.length})
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {settings.appMenus.map((menu: any) => {
                  const checked = roleForm.menuKeys.includes(menu.menu_key);
                  return (
                    <label
                      key={menu.menu_key}
                      className={`flex items-start gap-2 p-2.5 rounded-lg border text-xs cursor-pointer transition-colors ${
                        checked ? 'border-indigo-300 bg-indigo-50/50' : 'border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleRoleMenu(menu.menu_key)}
                        className="mt-0.5 accent-indigo-600"
                      />
                      <span>
                        <span className="font-semibold text-slate-900 block">{menu.label}</span>
                        <span className="text-slate-500">{menu.description}</span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-800 mb-2">
                Permissions API autorisées ({roleForm.permissionIds.length})
              </label>
              <div className="max-h-44 overflow-y-auto border border-slate-200 rounded-lg p-2.5 grid grid-cols-1 gap-1.5">
                {settings.permissions.map((perm: any) => (
                  <label key={perm.id} className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={roleForm.permissionIds.includes(perm.id)}
                      onChange={() => toggleRolePermission(perm.id)}
                    />
                    <span className="font-mono text-slate-900 font-medium">{perm.code}</span>
                    <span className="text-slate-500">· {perm.name}</span>
                  </label>
                ))}
              </div>
            </div>

            <button
              type="submit"
              className="w-full py-2 text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg cursor-pointer transition-colors"
            >
              {editingRoleId ? 'Enregistrer la fonction et ses menus' : 'Créer la fonction'}
            </button>
          </form>
        </div>
      )}

      {/* ============================================================ */}
      {/* TAB 3: USERS, ASSIGNMENTS & IMMEDIATE FORCED DISCONNECTION    */}
      {/* ============================================================ */}
      {subTab === 'users' && canAdmin && settings && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 bg-sky-50/40 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-bold text-slate-900">Utilisateurs & Contrôle des sessions ({settings.users.length})</h2>
                <p className="text-xs text-slate-500">
                  Créez des comptes, attribuez leurs fonctions/menus et déconnectez ou désactivez immédiatement un collaborateur absent ou parti.
                </p>
              </div>
              <button
                type="button"
                onClick={startNewUser}
                className="px-3 py-1.5 text-xs font-medium text-orange-700 bg-orange-50/70 border border-orange-200 rounded-lg hover:bg-orange-100 cursor-pointer whitespace-nowrap shrink-0 transition-colors"
              >
                + Nouvel utilisateur
              </button>
            </div>

            <div className="divide-y divide-slate-100">
              {settings.users.map((u: any) => {
                const isSelf = u.id === user.id;
                return (
                  <div key={u.id} className="p-5 space-y-2.5">
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-sm text-slate-900">
                            {u.first_name} {u.last_name}
                          </span>
                          {isSelf && <span className="text-xs font-mono font-medium text-orange-700">(Session actuelle)</span>}
                          <span className={`text-xs font-medium ${u.is_active ? 'text-emerald-700' : 'text-red-700'}`}>
                            · {u.is_active ? 'Actif' : 'Désactivé'}
                          </span>
                          <span className="text-xs font-mono text-slate-400">· Jeton v{u.token_version ?? 1}</span>
                        </div>
                        <div className="text-xs font-mono text-slate-500 mt-0.5">
                          {u.email} · {u.phone || '—'}
                        </div>
                        <div className="text-xs text-slate-700 mt-1">
                          Fonction : <span className="font-semibold">{u.role_name}</span> · Type :{' '}
                          {lookupLabel(catalog, 'account_type', u.account_type)}
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5">
                          Périmètre :{' '}
                          {u.account_type === 'PARTNER'
                            ? u.partner_name || 'Partenaire non lié'
                            : u.account_type === 'CUSTOMER'
                            ? u.customer_name || 'Client non lié'
                            : u.agency_names?.length
                            ? u.agency_names.join(', ')
                            : 'Toutes agences'}
                          {' · '}Dernière connexion : {formatDateTime(u.last_login_at)}
                        </div>
                        <div className="text-xs font-mono text-slate-500 mt-0.5">
                          Menus autorisés ({u.effective_menus?.length || 0}) : {(u.effective_menus || []).join(', ') || 'aucun'}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => startEditUser(u)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-sky-700 bg-sky-50/60 border border-sky-200 rounded-lg hover:bg-sky-100 cursor-pointer"
                        >
                          <Edit3 className="w-3 h-3" /> Modifier
                        </button>

                        {!isSelf && u.is_active === 1 && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleDisconnectUser(u, false)}
                              title="Révoquer immédiatement la session en cours tout en gardant le compte actif"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-lg hover:bg-amber-100 cursor-pointer"
                            >
                              <WifiOff className="w-3 h-3" /> Déconnecter
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDisconnectUser(u, true)}
                              title="Désactiver définitivement le compte et déconnecter sa session"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg hover:bg-red-100 cursor-pointer"
                            >
                              <PowerOff className="w-3 h-3" /> Désactiver
                            </button>
                          </>
                        )}

                        {!isSelf && u.is_active === 0 && (
                          <button
                            type="button"
                            onClick={() => handleReactivateUser(u)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 cursor-pointer"
                          >
                            <UserCheck className="w-3 h-3" /> Réactiver
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <form onSubmit={handleSaveUser} className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                {editingUserId ? <Users className="w-4 h-4 text-orange-600" /> : <UserPlus className="w-4 h-4 text-orange-600" />}
                <h3 className="text-sm font-bold text-slate-900">
                  {editingUserId ? `Modifier : ${userForm.firstName} ${userForm.lastName}` : 'Créer un compte utilisateur'}
                </h3>
              </div>
              {editingUserId && (
                <button type="button" onClick={startNewUser} className="text-xs text-slate-500 underline cursor-pointer">
                  Nouveau compte
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-600 mb-1">Prénom</label>
                <input
                  required
                  type="text"
                  value={userForm.firstName}
                  onChange={e => setUserForm({ ...userForm, firstName: e.target.value })}
                  className="w-full px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-600 mb-1">Nom</label>
                <input
                  required
                  type="text"
                  value={userForm.lastName}
                  onChange={e => setUserForm({ ...userForm, lastName: e.target.value })}
                  className="w-full px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-600 mb-1">Adresse e-mail</label>
                <input
                  required
                  disabled={Boolean(editingUserId)}
                  type="email"
                  value={userForm.email}
                  onChange={e => setUserForm({ ...userForm, email: e.target.value })}
                  placeholder="agent@ivoirefret.ci"
                  className="w-full px-3 py-1.5 text-sm font-mono bg-white border border-slate-300 rounded-lg disabled:bg-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-600 mb-1">Téléphone</label>
                <input
                  type="text"
                  value={userForm.phone}
                  onChange={e => setUserForm({ ...userForm, phone: e.target.value })}
                  className="w-full px-3 py-1.5 text-sm font-mono bg-white border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-600 mb-1">Type de compte</label>
                <select
                  value={userForm.accountType}
                  onChange={e => setUserForm({ ...userForm, accountType: e.target.value })}
                  className="w-full px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg"
                >
                  {accountTypeOpts.map(opt => (
                    <option key={opt.code} value={opt.code}>{opt.label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs text-slate-600 mb-1">
                  {editingUserId ? 'Nouveau mot de passe (optionnel)' : 'Mot de passe initial'}
                </label>
                <input
                  required={!editingUserId}
                  type="password"
                  value={userForm.password}
                  onChange={e => setUserForm({ ...userForm, password: e.target.value })}
                  placeholder={editingUserId ? 'Laisser vide pour conserver' : 'Minimum 6 caractères'}
                  className="w-full px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-800 mb-1.5">Fonction(s) attribuée(s)</label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 border border-slate-200 rounded-lg p-2.5">
                {settings.roles
                  .filter((r: any) => r.is_active)
                  .map((r: any) => (
                    <label key={r.id} className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={userForm.roleIds.includes(r.id)}
                        onChange={() => toggleUserRole(r.id)}
                      />
                      <span className="font-medium text-slate-900">{r.name}</span>
                    </label>
                  ))}
              </div>
            </div>

            {userForm.accountType === 'INTERNAL' && (
              <div>
                <label className="block text-xs font-semibold text-slate-800 mb-1.5">Agences rattachées</label>
                <div className="grid grid-cols-1 gap-1.5 border border-slate-200 rounded-lg p-2.5 max-h-32 overflow-y-auto">
                  {settings.agencies.map((ag: any) => (
                    <label key={ag.id} className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={userForm.agencyIds.includes(ag.id)}
                        onChange={() => toggleUserAgency(ag.id)}
                      />
                      <span>
                        {ag.name} ({ag.code}){ag.is_active ? '' : ' · désactivée'}
                      </span>
                    </label>
                  ))}
                </div>
              </div>
            )}

            {userForm.accountType === 'PARTNER' && (
              <div>
                <label className="block text-xs text-slate-600 mb-1">Transporteur partenaire rattaché</label>
                <select
                  value={userForm.partnerId}
                  onChange={e => setUserForm({ ...userForm, partnerId: e.target.value })}
                  className="w-full px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg"
                >
                  <option value="">— Sélectionner —</option>
                  {settings.partners.map((p: any) => (
                    <option key={p.id} value={p.id}>
                      {p.name}{p.is_active ? '' : ' (désactivé)'}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {userForm.accountType === 'CUSTOMER' && (
              <div>
                <label className="block text-xs text-slate-600 mb-1">Fiche client rattachée</label>
                <select
                  value={userForm.customerId}
                  onChange={e => setUserForm({ ...userForm, customerId: e.target.value })}
                  className="w-full px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg"
                >
                  <option value="">— Sélectionner —</option>
                  {customers.map(c => (
                    <option key={c.id} value={c.id}>{c.full_name} ({c.reference})</option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-800 mb-1.5">
                Personnalisation exceptionnelle des menus (optionnel)
              </label>
              <div className="border border-slate-200 rounded-lg divide-y divide-slate-100 max-h-44 overflow-y-auto">
                {settings.appMenus.map((m: any) => (
                  <div key={m.menu_key} className="flex items-center justify-between px-3 py-1.5 text-xs">
                    <span className="text-slate-700 font-medium">{m.label}</span>
                    <select
                      value={userForm.customMenus[m.menu_key] || 'inherit'}
                      onChange={e =>
                        setUserForm(prev => ({
                          ...prev,
                          customMenus: {
                            ...prev.customMenus,
                            [m.menu_key]: e.target.value as 'inherit' | 'allow' | 'deny',
                          },
                        }))
                      }
                      className="px-2 py-1 text-xs bg-white border border-slate-300 rounded"
                    >
                      <option value="inherit">Hériter fonction</option>
                      <option value="allow">Autoriser</option>
                      <option value="deny">Masquer</option>
                    </select>
                  </div>
                ))}
              </div>
            </div>

            <button
              type="submit"
              className="w-full py-2 text-sm font-medium text-white bg-orange-600 hover:bg-orange-700 rounded-lg cursor-pointer transition-colors"
            >
              {editingUserId ? 'Mettre à jour le compte' : 'Créer le compte utilisateur'}
            </button>
          </form>
        </div>
      )}

      {/* ============================================================ */}
      {/* TAB 4: AGENCIES                                               */}
      {/* ============================================================ */}
      {subTab === 'agencies' && canAdmin && settings && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 bg-emerald-50/40 flex items-center gap-2">
              <Building2 className="w-4 h-4 text-emerald-700" />
              <h2 className="text-sm font-bold text-slate-900">Agences & Zones géographiques ({settings.agencies.length})</h2>
            </div>
            <div className="divide-y divide-slate-100">
              {settings.agencies.map((ag: any) => (
                <div key={ag.id} className="p-4 flex items-center justify-between text-sm gap-4">
                  <div>
                    <div className="font-semibold text-slate-900">
                      {ag.name} {ag.is_hub ? '· Hub principal' : ''}
                    </div>
                    <div className="text-xs text-slate-500">
                      {ag.city_name} · {ag.zone_name || 'Zone centrale'} · {ag.address} · {ag.phone}
                    </div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <span className="font-mono text-xs text-slate-600">{ag.code}</span>
                    <button
                      type="button"
                      onClick={() => handleToggleAgency(ag.id, !ag.is_active)}
                      className="text-xs underline text-slate-700 hover:text-slate-900 cursor-pointer"
                    >
                      {ag.is_active ? 'Désactiver' : 'Activer'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <form onSubmit={handleAddAgency} className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-3">
            <h3 className="text-sm font-bold text-slate-900">Créer une agence + entrepôt associé</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-600 mb-1">Code agence</label>
                <input
                  required
                  type="text"
                  value={newAgency.code}
                  onChange={e => setNewAgency({ ...newAgency, code: e.target.value })}
                  placeholder="Ex: ABJ-YOP"
                  className="w-full px-3 py-1.5 text-sm font-mono bg-white border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-600 mb-1">Ville</label>
                <select
                  value={newAgency.cityId}
                  onChange={e => setNewAgency({ ...newAgency, cityId: e.target.value })}
                  className="w-full px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg"
                >
                  {settings.cities.map((c: any) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs text-slate-600 mb-1">Nom de l&apos;agence</label>
              <input
                required
                type="text"
                value={newAgency.name}
                onChange={e => setNewAgency({ ...newAgency, name: e.target.value })}
                placeholder="Ex: Agence Yopougon"
                className="w-full px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-600 mb-1">Adresse</label>
              <input
                required
                type="text"
                value={newAgency.address}
                onChange={e => setNewAgency({ ...newAgency, address: e.target.value })}
                className="w-full px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-600 mb-1">Téléphone</label>
                <input
                  required
                  type="text"
                  value={newAgency.phone}
                  onChange={e => setNewAgency({ ...newAgency, phone: e.target.value })}
                  placeholder="+225 27..."
                  className="w-full px-3 py-1.5 text-sm font-mono bg-white border border-slate-300 rounded-lg"
                />
              </div>
              <div className="flex items-end pb-1">
                <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newAgency.isHub}
                    onChange={e => setNewAgency({ ...newAgency, isHub: e.target.checked })}
                  />
                  Hub logistique central
                </label>
              </div>
            </div>
            <button type="submit" className="w-full py-2 text-sm font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer transition-colors">
              Créer l&apos;agence
            </button>
          </form>
        </div>
      )}

      {/* ============================================================ */}
      {/* TAB 5: CUSTOMERS                                              */}
      {/* ============================================================ */}
      {subTab === 'customers' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 bg-sky-50/40">
              <h2 className="text-sm font-bold text-slate-900">Répertoire clients ({customers.length})</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="text-xs text-slate-500 border-b border-slate-200 bg-slate-50">
                  <tr>
                    <th className="py-2.5 px-6 font-medium">Référence</th>
                    <th className="py-2.5 px-4 font-medium">Nom / Raison sociale</th>
                    <th className="py-2.5 px-4 font-medium">Type & Conditions</th>
                    <th className="py-2.5 px-4 font-medium">Téléphone</th>
                    <th className="py-2.5 px-6 font-medium text-right">Expéditions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {customers.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-6 px-6 text-center text-xs text-slate-500">
                        Aucun client enregistré dans ce périmètre.
                      </td>
                    </tr>
                  ) : (
                    customers.map(c => (
                      <tr key={c.id}>
                        <td className="py-3 px-6 font-mono font-medium text-slate-900">{c.reference}</td>
                        <td className="py-3 px-4">
                          <div className="font-medium text-slate-900">{c.full_name}</div>
                          <div className="text-xs text-slate-500">{c.city_name} · {c.address}</div>
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-600">
                          {lookupLabel(catalog, 'customer_type', c.customer_type)} · {lookupLabel(catalog, 'payment_terms', c.payment_terms)}
                        </td>
                        <td className="py-3 px-4 font-mono text-xs text-slate-700">{c.phone}</td>
                        <td className="py-3 px-6 text-right font-mono tabular-nums">{c.shipments_count}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {user.account_type === 'INTERNAL' && (
            <form onSubmit={handleAddCustomer} className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-6 space-y-3">
              <h3 className="text-sm font-bold text-slate-900">Enregistrer un client</h3>
              <div>
                <label className="block text-xs text-slate-600 mb-1">Type de compte</label>
                <select
                  value={newCustomer.customerType}
                  onChange={e => setNewCustomer({ ...newCustomer, customerType: e.target.value })}
                  className="w-full px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg"
                >
                  {customerTypeOpts.map(opt => (
                    <option key={opt.code} value={opt.code}>{opt.label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs text-slate-600 mb-1">Nom complet ou Raison sociale</label>
                <input
                  required
                  type="text"
                  value={newCustomer.fullName}
                  onChange={e => setNewCustomer({ ...newCustomer, fullName: e.target.value })}
                  className="w-full px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-600 mb-1">Téléphone</label>
                <input
                  required
                  type="text"
                  value={newCustomer.phone}
                  onChange={e => setNewCustomer({ ...newCustomer, phone: e.target.value })}
                  placeholder="+225 07..."
                  className="w-full px-3 py-1.5 text-sm font-mono bg-white border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-600 mb-1">Ville</label>
                <select
                  value={newCustomer.cityId}
                  onChange={e => setNewCustomer({ ...newCustomer, cityId: e.target.value })}
                  className="w-full px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg"
                >
                  {catalog?.cities.map(c => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs text-slate-600 mb-1">Adresse</label>
                <input
                  required
                  type="text"
                  value={newCustomer.address}
                  onChange={e => setNewCustomer({ ...newCustomer, address: e.target.value })}
                  className="w-full px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-600 mb-1">Conditions de paiement</label>
                <select
                  value={newCustomer.paymentTerms}
                  onChange={e => setNewCustomer({ ...newCustomer, paymentTerms: e.target.value })}
                  className="w-full px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg"
                >
                  {paymentTermsOpts.map(opt => (
                    <option key={opt.code} value={opt.code}>{opt.label}</option>
                  ))}
                </select>
              </div>
              <button type="submit" className="w-full py-2 text-sm font-medium text-white bg-orange-600 hover:bg-orange-700 rounded-lg cursor-pointer transition-colors">
                Ajouter le client
              </button>
            </form>
          )}
        </div>
      )}

      {/* ============================================================ */}
      {/* TAB 6: CLAIMS                                                 */}
      {/* ============================================================ */}
      {subTab === 'claims' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 bg-amber-50/40">
              <h2 className="text-sm font-bold text-slate-900">Réclamations & Litiges ({claims.length})</h2>
            </div>
            <div className="divide-y divide-slate-100">
              {claims.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500">Aucune réclamation ouverte dans votre périmètre.</div>
              ) : (
                claims.map(cl => (
                  <div key={cl.id} className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <div className="text-xs font-mono text-slate-500">
                        <span className="font-bold text-slate-900">{cl.claim_number}</span> · {cl.tracking_number} ·{' '}
                        <span className={statusTextColor(cl.status)}>{statusLabel(CLAIM_STATUS_LABELS, cl.status)}</span>
                      </div>
                      <p className="text-sm text-slate-800 mt-1">{cl.description}</p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Client : {cl.customer_name || '—'} · Motif : {lookupLabel(catalog, 'claim_type', cl.claim_type)} ·{' '}
                        {formatDateTime(cl.created_at)}
                      </p>
                      {cl.resolution_notes && (
                        <p className="text-xs text-emerald-700 mt-1">Note : {cl.resolution_notes}</p>
                      )}
                    </div>
                    {user.account_type === 'INTERNAL' && !['RESOLVED', 'REJECTED'].includes(cl.status) && (
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {cl.status === 'OPEN' && (
                          <button
                            type="button"
                            onClick={() => handleUpdateClaimStatus(cl.id, 'INVESTIGATING')}
                            className="px-3 py-1.5 text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 hover:bg-amber-100 rounded-lg cursor-pointer"
                          >
                            Instruire
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleUpdateClaimStatus(cl.id, 'RESOLVED')}
                          className="px-3 py-1.5 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer"
                        >
                          Marquer résolue
                        </button>
                        <button
                          type="button"
                          onClick={() => handleUpdateClaimStatus(cl.id, 'REJECTED')}
                          className="px-3 py-1.5 text-xs font-medium text-red-700 bg-red-50 border border-red-200 hover:bg-red-100 rounded-lg cursor-pointer"
                        >
                          Rejeter
                        </button>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>

          <form onSubmit={handleAddClaim} className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-6 space-y-3">
            <h3 className="text-sm font-bold text-slate-900">Ouvrir une réclamation</h3>
            <div>
              <label className="block text-xs text-slate-600 mb-1">Colis concerné</label>
              <select
                value={newClaim.packageId}
                onChange={e => setNewClaim({ ...newClaim, packageId: e.target.value })}
                className="w-full px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg"
              >
                {packages.length === 0 ? (
                  <option value="">Aucun colis disponible</option>
                ) : (
                  packages.map(p => (
                    <option key={p.id} value={p.id}>{p.tracking_number} — {p.description}</option>
                  ))
                )}
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-600 mb-1">Motif</label>
              <select
                value={newClaim.claimType}
                onChange={e => setNewClaim({ ...newClaim, claimType: e.target.value })}
                className="w-full px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg"
              >
                {claimTypeOpts.map(opt => (
                  <option key={opt.code} value={opt.code}>{opt.label}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-600 mb-1">Description détaillée</label>
              <textarea
                required
                rows={3}
                value={newClaim.description}
                onChange={e => setNewClaim({ ...newClaim, description: e.target.value })}
                className="w-full px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg"
              />
            </div>
            <button
              type="submit"
              disabled={!newClaim.packageId}
              className="w-full py-2 text-sm font-medium text-white bg-orange-600 hover:bg-orange-700 rounded-lg cursor-pointer transition-colors disabled:opacity-50"
            >
              Enregistrer la réclamation
            </button>
          </form>
        </div>
      )}

      {/* ============================================================ */}
      {/* TAB 7: AUDIT LOG                                              */}
      {/* ============================================================ */}
      {subTab === 'audit' && canAdmin && settings && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 bg-indigo-50/40">
            <h2 className="text-sm font-bold text-slate-900">Journal d&apos;audit immuable (opérations sensibles & sessions)</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="text-slate-500 border-b border-slate-200 bg-slate-50">
                <tr>
                  <th className="py-2.5 px-6 font-medium">Action</th>
                  <th className="py-2.5 px-4 font-medium">Objet</th>
                  <th className="py-2.5 px-4 font-medium">Auteur</th>
                  <th className="py-2.5 px-4 font-medium">Détails</th>
                  <th className="py-2.5 px-6 font-medium text-right">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {settings.auditLogs.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-6 px-6 text-center text-xs text-slate-500">
                      Aucune entrée dans le journal d&apos;audit.
                    </td>
                  </tr>
                ) : (
                  settings.auditLogs.map((log: any) => (
                    <tr key={log.id}>
                      <td className="py-2.5 px-6 font-mono font-semibold text-slate-900">{log.action}</td>
                      <td className="py-2.5 px-4 font-mono text-slate-600">{log.entity_type}</td>
                      <td className="py-2.5 px-4 text-slate-700">{log.user_name || 'Système'}</td>
                      <td className="py-2.5 px-4 font-mono text-slate-500 max-w-md truncate">{log.new_values_json || '—'}</td>
                      <td className="py-2.5 px-6 text-right font-mono tabular-nums text-slate-500">{formatDateTime(log.created_at)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
