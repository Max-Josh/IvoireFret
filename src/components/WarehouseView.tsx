import React, { useEffect, useState } from 'react';
import { ArrowRightLeft, Plus, Search } from 'lucide-react';
import { apiFetch, formatDateTime, getLookupOptions, LOGISTIC_LABELS, lookupLabel, MOVEMENT_TYPE_LABELS, statusLabel } from '../lib/api.ts';
import type { CatalogData } from '../types.ts';
import { APP_IMAGES, ModuleInfoBanner } from './InfoMediaBanner.tsx';

export function WarehouseView() {
  const [data, setData] = useState<any>(null);
  const [catalog, setCatalog] = useState<CatalogData | null>(null);
  const [selectedWhId, setSelectedWhId] = useState<string>('');
  const [finderQuery, setFinderQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // Move / Putaway state
  const [movePkgId, setMovePkgId] = useState('');
  const [moveToLocId, setMoveToLocId] = useState('');
  const [moveNotes, setMoveNotes] = useState('');

  // New location state
  const [newLoc, setNewLoc] = useState({
    parentId: '',
    code: '',
    name: '',
    locationType: 'BIN',
    maxCapacity: '20',
    maxWeightKg: '250',
  });

  async function loadData() {
    setLoading(true);
    try {
      const [res, catRes] = await Promise.all([
        apiFetch<any>('/api/warehouses'),
        apiFetch<CatalogData>('/api/public/catalog'),
      ]);
      setData(res);
      setCatalog(catRes);
      if (!selectedWhId && res.warehouses.length > 0) {
        setSelectedWhId(res.warehouses[0].id);
      }
      if (!movePkgId && res.packagesInWarehouses.length > 0) {
        setMovePkgId(res.packagesInWarehouses[0].id);
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
  }, []);

  async function handleMove(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setSuccess('');
    try {
      const res = await apiFetch<{ path: string }>('/api/warehouses/move-package', {
        method: 'POST',
        body: JSON.stringify({ packageId: movePkgId, toLocationId: moveToLocId, notes: moveNotes }),
      });
      setSuccess(`Colis déplacé avec succès vers : ${res.path}`);
      setMoveNotes('');
      await loadData();
    } catch (err: any) {
      setError(err.message);
    }
  }

  async function handleCreateLocation(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setSuccess('');
    try {
      await apiFetch('/api/warehouses/locations', {
        method: 'POST',
        body: JSON.stringify({
          warehouseId: selectedWhId,
          parentId: newLoc.parentId || null,
          code: newLoc.code,
          name: newLoc.name,
          locationType: newLoc.locationType,
          maxCapacity: Number(newLoc.maxCapacity) || 20,
          maxWeightKg: Number(newLoc.maxWeightKg) || 250,
        }),
      });
      setSuccess(`Emplacement ${newLoc.code.toUpperCase()} ajouté à l'entrepôt.`);
      setNewLoc({ parentId: '', code: '', name: '', locationType: 'BIN', maxCapacity: '20', maxWeightKg: '250' });
      await loadData();
    } catch (err: any) {
      setError(err.message);
    }
  }

  if (loading || !data) {
    return <div className="p-6 bg-white border border-slate-200 rounded-xl text-sm text-slate-500">Chargement des entrepôts...</div>;
  }

  const whLocations = data.locations.filter((l: any) => l.warehouse_id === selectedWhId);
  const currentMovePkg = data.packagesInWarehouses.find((p: any) => p.id === movePkgId);
  const filteredPkgs = data.packagesInWarehouses.filter((p: any) => {
    const q = finderQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      p.tracking_number.toLowerCase().includes(q) ||
      p.description.toLowerCase().includes(q) ||
      (p.path || '').toLowerCase().includes(q) ||
      (p.location_code || '').toLowerCase().includes(q)
    );
  });

  function renderTree(parentId: string | null, depth = 0, visited = new Set<string>()): React.ReactNode {
    if (depth > 10) return null;
    const children = whLocations.filter((l: any) => l.parent_id === parentId && !visited.has(l.id));
    return children.map((loc: any) => {
      const nextVisited = new Set(visited);
      nextVisited.add(loc.id);
      const pct = loc.max_capacity > 0 ? Math.min(100, Math.round((loc.current_count / loc.max_capacity) * 100)) : 0;
      const pkgsHere = data.packagesInWarehouses.filter((p: any) => p.current_location_id === loc.id);
      return (
        <div key={loc.id} style={{ marginLeft: `${depth * 18}px` }} className="mt-2">
          <div className="p-3 rounded-lg border border-slate-200 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2 text-xs">
                <span className="font-mono font-semibold text-slate-900">{loc.code}</span>
                <span className="text-slate-400">·</span>
                <span className="font-medium text-slate-700">{loc.name}</span>
                <span className="text-slate-400">·</span>
                <span className="text-slate-500">{lookupLabel(catalog, 'location_type', loc.location_type)}</span>
              </div>
              {pkgsHere.length > 0 && (
                <div className="mt-1.5 flex flex-wrap gap-2 text-xs font-mono text-emerald-800">
                  {pkgsHere.map((p: any) => (
                    <span key={p.id}>Colis présent : {p.tracking_number} ({p.weight_kg} kg)</span>
                  ))}
                </div>
              )}
            </div>
            <div className="flex items-center gap-3 shrink-0">
              <span className="text-xs font-mono tabular-nums text-slate-600">
                {loc.current_count} / {loc.max_capacity} ({pct}%)
              </span>
              <div className="w-20 h-1.5 bg-slate-200 rounded-full overflow-hidden">
                <div
                  className={`h-full ${pct >= 85 ? 'bg-rose-600' : pct >= 60 ? 'bg-amber-500' : 'bg-indigo-600'}`}
                  style={{ width: `${pct}%` }}
                />
              </div>
            </div>
          </div>
          {renderTree(loc.id, depth + 1, nextVisited)}
        </div>
      );
    });
  }

  return (
    <div className="space-y-6">
      <ModuleInfoBanner
        imageSrc={APP_IMAGES.warehouseRacking}
        imageAlt="Rayonnages numérotés et allées organisées dans un entrepôt IvoireFret"
        imageLabel="Entrepôt → Zone → Rayon → Étagère → Emplacement"
        fallbackKind="warehouse"
        kicker="À titre informatif · Stockage hiérarchique"
        title="Localisation physique exacte des colis sur 5 niveaux d'entrepôt"
        description="Chaque colis stocké est rattaché à un emplacement précis (Zone, Rayon, Étagère, Niveau ou Casier). Les déplacements internes actualisent automatiquement les taux de remplissage."
        highlights={[
          'Contrôle de capacité en temps réel',
          'Historique immuable de chaque mouvement',
          'Recherche instantanée par code ou article',
        ]}
        accent="indigo"
      />
      {error && <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">{error}</div>}
      {success && <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-800">{success}</div>}

      {/* Warehouse Switcher & Physical Package Finder */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h2 className="text-base font-bold text-slate-900">Arborescence des emplacements physiques</h2>
            <select
              value={selectedWhId}
              onChange={e => {
                setSelectedWhId(e.target.value);
                setNewLoc(prev => ({ ...prev, parentId: '' }));
              }}
              className="px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg"
            >
              {data.warehouses.map((w: any) => (
                <option key={w.id} value={w.id}>
                  {w.name} ({w.stored_packages_count} colis)
                </option>
              ))}
            </select>
          </div>
          <div className="max-h-[460px] overflow-y-auto pr-1">
            {whLocations.length === 0 ? (
              <p className="text-xs text-slate-500 py-4">Aucun emplacement configuré dans cet entrepôt.</p>
            ) : (
              renderTree(null)
            )}
          </div>
        </div>

        {/* Right Column: Putaway/Move + Add Location */}
        <div className="lg:col-span-5 space-y-6">
          <form onSubmit={handleMove} className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex items-center gap-2">
              <ArrowRightLeft className="w-4 h-4 text-orange-600" />
              <h3 className="text-sm font-bold text-slate-900">Rangement / Mouvement de colis</h3>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Colis en entrepôt</label>
              <select
                value={movePkgId}
                onChange={e => setMovePkgId(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              >
                {data.packagesInWarehouses.map((p: any) => (
                  <option key={p.id} value={p.id}>
                    {p.tracking_number} — {p.location_code || 'Transit'} ({p.description})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Nouvel emplacement cible</label>
              <select
                required
                value={moveToLocId}
                onChange={e => setMoveToLocId(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              >
                <option value="">Choisir un emplacement...</option>
                {data.locations
                  .filter((l: any) => l.id !== currentMovePkg?.current_location_id)
                  .map((l: any) => (
                    <option key={l.id} value={l.id}>
                      {l.warehouse_name} · {l.code} — {l.name} ({l.current_count}/{l.max_capacity})
                    </option>
                  ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Motif du mouvement</label>
              <input
                type="text"
                value={moveNotes}
                onChange={e => setMoveNotes(e.target.value)}
                placeholder="Ex: Rangement rayon sécurisé après contrôle"
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              />
            </div>
            <button
              type="submit"
              disabled={!movePkgId || !moveToLocId}
              className="w-full py-2 px-4 text-sm font-medium text-white bg-orange-600 hover:bg-orange-700 rounded-lg cursor-pointer disabled:opacity-50"
            >
              Enregistrer le mouvement
            </button>
          </form>

          <form onSubmit={handleCreateLocation} className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
            <div className="flex items-center gap-2">
              <Plus className="w-4 h-4 text-indigo-600" />
              <h3 className="text-sm font-bold text-slate-900">Configurer un nouvel emplacement</h3>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-600 mb-1">Type</label>
                <select
                  value={newLoc.locationType}
                  onChange={e => setNewLoc({ ...newLoc, locationType: e.target.value })}
                  className="w-full px-2.5 py-1.5 text-sm bg-white border border-slate-300 rounded-lg"
                >
                  {getLookupOptions(catalog, 'location_type', [
                    { code: 'ZONE', label: 'Zone' },
                    { code: 'RACK', label: 'Rayon' },
                    { code: 'SHELF', label: 'Étagère' },
                    { code: 'LEVEL', label: 'Niveau' },
                    { code: 'BIN', label: 'Emplacement' },
                    { code: 'TRANSIT', label: 'Zone de transit' },
                  ]).map(opt => (
                    <option key={opt.code} value={opt.code}>{opt.label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs text-slate-600 mb-1">Parent (optionnel)</label>
                <select
                  value={newLoc.parentId}
                  onChange={e => setNewLoc({ ...newLoc, parentId: e.target.value })}
                  className="w-full px-2.5 py-1.5 text-sm bg-white border border-slate-300 rounded-lg"
                >
                  <option value="">Racine entrepôt</option>
                  {whLocations.map((l: any) => (
                    <option key={l.id} value={l.id}>{l.code} — {l.name}</option>
                  ))}
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-600 mb-1">Code unique</label>
                <input
                  required
                  type="text"
                  value={newLoc.code}
                  onChange={e => setNewLoc({ ...newLoc, code: e.target.value })}
                  placeholder="Ex: SP-ZA-R02"
                  className="w-full px-2.5 py-1.5 text-sm font-mono bg-white border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-600 mb-1">Libellé</label>
                <input
                  required
                  type="text"
                  value={newLoc.name}
                  onChange={e => setNewLoc({ ...newLoc, name: e.target.value })}
                  placeholder="Ex: Rayon 02"
                  className="w-full px-2.5 py-1.5 text-sm bg-white border border-slate-300 rounded-lg"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-600 mb-1">Capacité max (colis)</label>
                <input
                  type="number"
                  min="1"
                  value={newLoc.maxCapacity}
                  onChange={e => setNewLoc({ ...newLoc, maxCapacity: e.target.value })}
                  className="w-full px-2.5 py-1.5 text-sm font-mono bg-white border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-600 mb-1">Poids max (kg)</label>
                <input
                  type="number"
                  min="1"
                  value={newLoc.maxWeightKg}
                  onChange={e => setNewLoc({ ...newLoc, maxWeightKg: e.target.value })}
                  className="w-full px-2.5 py-1.5 text-sm font-mono bg-white border border-slate-300 rounded-lg"
                />
              </div>
            </div>
            <button
              type="submit"
              className="w-full py-2 px-4 text-xs font-medium text-indigo-900 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 rounded-lg cursor-pointer"
            >
              Créer l&apos;emplacement
            </button>
          </form>
        </div>
      </div>

      {/* Physical Search Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h3 className="text-sm font-bold text-slate-900">Recherche physique des colis stockés</h3>
          <div className="relative w-full sm:w-80">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={finderQuery}
              onChange={e => setFinderQuery(e.target.value)}
              placeholder="Localiser par COL-..., rayon, article..."
              className="w-full pl-9 pr-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg"
            />
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="text-xs text-slate-500 border-b border-slate-200 bg-slate-50">
              <tr>
                <th className="py-2.5 px-6 font-medium">N° Colis</th>
                <th className="py-2.5 px-4 font-medium">Description</th>
                <th className="py-2.5 px-4 font-medium">Statut</th>
                <th className="py-2.5 px-6 font-medium">Chemin physique complet</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredPkgs.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-6 px-6 text-center text-xs text-slate-500">
                    Aucun colis trouvé dans les entrepôts pour ce critère.
                  </td>
                </tr>
              ) : (
                filteredPkgs.map((p: any) => (
                  <tr key={p.id} className="hover:bg-slate-50">
                    <td className="py-3 px-6 font-mono font-semibold text-slate-900">{p.tracking_number}</td>
                    <td className="py-3 px-4 text-slate-700">{p.category_name} · {p.description}</td>
                    <td className="py-3 px-4 text-slate-700">{LOGISTIC_LABELS[p.logistic_status] || p.logistic_status}</td>
                    <td className="py-3 px-6 font-mono text-xs text-emerald-800">{p.path || p.location_code || 'Zone transit'}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Stock Movement Log */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200">
          <h3 className="text-sm font-bold text-slate-900">Historique des mouvements de stock</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="text-slate-500 border-b border-slate-200 bg-slate-50">
              <tr>
                <th className="py-2.5 px-6 font-medium">Colis</th>
                <th className="py-2.5 px-4 font-medium">Type</th>
                <th className="py-2.5 px-4 font-medium">Origine → Destination</th>
                <th className="py-2.5 px-4 font-medium">Opérateur</th>
                <th className="py-2.5 px-6 font-medium text-right">Date</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.movements.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-6 px-6 text-center text-xs text-slate-500">
                    Aucun mouvement enregistré pour le moment.
                  </td>
                </tr>
              ) : (
                data.movements.map((m: any) => (
                  <tr key={m.id}>
                    <td className="py-2.5 px-6 font-mono font-medium text-slate-900">{m.tracking_number}</td>
                    <td className="py-2.5 px-4 text-slate-700">{statusLabel(MOVEMENT_TYPE_LABELS, m.movement_type)}</td>
                    <td className="py-2.5 px-4 font-mono text-slate-600">
                      {m.from_code || 'Entrée'} → {m.to_code || 'Sortie'}
                    </td>
                    <td className="py-2.5 px-4 text-slate-600">{m.performed_by_name}</td>
                    <td className="py-2.5 px-6 text-right font-mono tabular-nums text-slate-500">{formatDateTime(m.created_at)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
