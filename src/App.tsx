import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import {
  Boxes,
  ClipboardList,
  CreditCard,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  Settings,
  ShieldCheck,
  Truck,
  X,
} from 'lucide-react';
import { AdminSettingsView } from './components/AdminSettingsView.tsx';
import { DashboardView } from './components/DashboardView.tsx';
import { DeliveriesView } from './components/DeliveriesView.tsx';
import { FinanceView } from './components/FinanceView.tsx';
import { LoginModal } from './components/LoginModal.tsx';
import { PackagesView } from './components/PackagesView.tsx';
import { PublicPortal } from './components/PublicPortal.tsx';
import { ShipmentsView } from './components/ShipmentsView.tsx';
import { TransportView } from './components/TransportView.tsx';
import { WarehouseView } from './components/WarehouseView.tsx';
import { apiFetch, setAuthToken } from './lib/api.ts';
import type { AuthUser, WorkspaceTab } from './types.ts';

const AVATAR_IMG = '/src/assets/images/avatar_agency_director_1795109056023.jpg';

interface NavItem {
  id: WorkspaceTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Tableau de bord', icon: LayoutDashboard },
  { id: 'shipments', label: 'Expéditions & Demandes', icon: ClipboardList },
  { id: 'packages', label: 'Colis & Suivi individuel', icon: Package },
  { id: 'warehouse', label: 'Entrepôts & Emplacements', icon: Boxes },
  { id: 'transport', label: 'Transport & Partenaires', icon: Truck },
  { id: 'deliveries', label: 'Livraisons & Preuve OTP', icon: ShieldCheck },
  { id: 'finance', label: 'Tarifs & Finances', icon: CreditCard },
  { id: 'settings', label: 'Paramétrage & Admin', icon: Settings },
];

export default function App() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [showLogin, setShowLogin] = useState(false);
  const [sessionNotice, setSessionNotice] = useState('');
  const [showPublicMode, setShowPublicMode] = useState(false);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);

  async function refreshMe() {
    try {
      const res = await apiFetch<{ user: AuthUser | null }>('/api/auth/me');
      setUser(res.user);
    } catch {
      setUser(null);
    } finally {
      setAuthChecked(true);
    }
  }

  useEffect(() => {
    refreshMe();

    const onUnauthorized = (ev: Event) => {
      const detail = (ev as CustomEvent<{ message?: string }>).detail;
      setUser(null);
      setShowPublicMode(false);
      setSessionNotice(detail?.message || 'Votre session a été déconnectée par un administrateur.');
      setShowLogin(true);
    };

    window.addEventListener('ivoirefret:unauthorized', onUnauthorized);
    return () => window.removeEventListener('ivoirefret:unauthorized', onUnauthorized);
  }, []);

  // Poll session validity every 15s and on window focus so forced disconnections take effect even when idle
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    const verifySession = () => {
      apiFetch<{ user: AuthUser | null }>('/api/auth/me')
        .then(res => {
          if (cancelled) return;
          if (!res.user) {
            setAuthToken(null);
            setUser(null);
            setShowPublicMode(false);
            setSessionNotice('Votre session n\'est plus active. Veuillez vous reconnecter.');
            setShowLogin(true);
          } else {
            setUser(res.user);
          }
        })
        .catch(() => {
          // 401 listener handles session termination notice
        });
    };

    const interval = window.setInterval(verifySession, 15000);
    window.addEventListener('focus', verifySession);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
      window.removeEventListener('focus', verifySession);
    };
  }, [user?.id]);

  async function handleLogout() {
    await apiFetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    setAuthToken(null);
    setUser(null);
    setSessionNotice('');
    setActiveTab('dashboard');
    setShowPublicMode(false);
  }

  if (!authChecked) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center text-sm text-slate-500">
        Chargement de la plateforme IvoireFret...
      </div>
    );
  }

  if (!user || showPublicMode) {
    return (
      <>
        <PublicPortal
          onOpenLogin={() => {
            if (user) {
              setShowPublicMode(false);
            } else {
              setShowLogin(true);
            }
          }}
        />
        {showLogin && (
          <LoginModal
            notice={sessionNotice}
            onClose={() => {
              setShowLogin(false);
              setSessionNotice('');
            }}
            onSuccess={loggedUser => {
              setUser(loggedUser);
              setSessionNotice('');
              setShowLogin(false);
              setShowPublicMode(false);
              const firstMenu = loggedUser.allowed_menus?.[0];
              setActiveTab(firstMenu || (loggedUser.account_type === 'PARTNER' ? 'transport' : 'dashboard'));
            }}
          />
        )}
      </>
    );
  }

  const visibleNav = NAV_ITEMS.filter(item =>
    Array.isArray(user.allowed_menus) ? user.allowed_menus.includes(item.id) : true
  );
  const currentNav = visibleNav.find(n => n.id === activeTab) || visibleNav[0] || null;

  const portalLabel =
    user.account_type === 'PARTNER'
      ? 'Portail Partenaire'
      : user.account_type === 'CUSTOMER'
      ? 'Espace Client'
      : 'Espace Opérations';

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex">
      {/* Sidebar Desktop (256px) */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 bg-slate-950 text-slate-100 border-r border-slate-800 no-print">
        <div className="h-16 px-6 border-b border-slate-800/80 flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-orange-500 to-orange-600 flex items-center justify-center text-white shrink-0">
            <Package className="w-4 h-4" />
          </div>
          <span className="text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0">
            Ivoire<span className="text-orange-400">Fret</span>
          </span>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          {visibleNav.map(item => {
            const Icon = item.icon;
            const active = currentNav?.id === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-orange-600 text-white shadow-sm'
                    : 'text-slate-300 hover:bg-slate-900 hover:text-white'
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-white' : 'text-slate-400'}`} />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-800/80 bg-slate-900/50 space-y-3">
          <div className="flex items-center gap-3">
            {!avatarFailed ? (
              <img
                src={AVATAR_IMG}
                alt={`${user.first_name} ${user.last_name}`}
                referrerPolicy="no-referrer"
                onError={() => setAvatarFailed(true)}
                className="w-9 h-9 rounded-full object-cover border-2 border-orange-500/70 shrink-0"
              />
            ) : (
              <div className="w-9 h-9 rounded-full bg-orange-600 flex items-center justify-center text-xs font-bold text-white shrink-0">
                {(user.first_name?.[0] || '') + (user.last_name?.[0] || '') || 'IF'}
              </div>
            )}
            <div className="min-w-0">
              <p className="text-xs font-semibold text-white truncate">
                {user.first_name} {user.last_name}
              </p>
              <p className="text-xs text-emerald-400 truncate">{user.roles[0] || portalLabel}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 rounded-lg transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5 text-orange-400" />
            <span>Déconnexion</span>
          </button>
        </div>
      </aside>

      {/* Mobile Sidebar Overlay */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div className="fixed inset-0 bg-slate-950/60" onClick={() => setMobileMenuOpen(false)} />
          <aside className="relative w-64 max-w-full bg-slate-950 text-slate-100 h-full border-r border-slate-800 flex flex-col z-50">
            <div className="h-16 px-5 border-b border-slate-800 flex items-center justify-between">
              <span className="text-lg font-bold text-white">
                Ivoire<span className="text-orange-400">Fret</span>
              </span>
              <button type="button" onClick={() => setMobileMenuOpen(false)} className="p-1.5 text-slate-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1">
              {visibleNav.map(item => {
                const Icon = item.icon;
                const active = currentNav?.id === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-lg ${
                      active ? 'bg-orange-600 text-white' : 'text-slate-300 hover:bg-slate-900 hover:text-white'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-slate-800">
              <button
                type="button"
                onClick={handleLogout}
                className="w-full py-2 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 rounded-lg"
              >
                Déconnexion
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        <header className="h-16 bg-white border-b border-slate-200 px-6 flex items-center justify-between gap-4 sticky top-0 z-20 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900"
              aria-label="Menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm truncate">
              <span className="text-slate-500 whitespace-nowrap">{portalLabel}</span>
              <span className="text-slate-300">/</span>
              <span className="font-semibold text-orange-700 truncate">{currentNav ? currentNav.label : 'Aucun menu attribué'}</span>
            </div>
          </div>

          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={() => setShowPublicMode(true)}
              className="px-3.5 py-1.5 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Portail public suivi
            </button>
          </div>
        </header>

        <main className="flex-1 p-6 max-w-[1320px] w-full mx-auto">
          {currentNav ? (
            <motion.div
              key={currentNav.id}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.18 }}
            >
              {currentNav.id === 'dashboard' && <DashboardView user={user} onNavigate={setActiveTab} />}
              {currentNav.id === 'shipments' && <ShipmentsView user={user} />}
              {currentNav.id === 'packages' && <PackagesView user={user} />}
              {currentNav.id === 'warehouse' && <WarehouseView />}
              {currentNav.id === 'transport' && <TransportView user={user} />}
              {currentNav.id === 'deliveries' && <DeliveriesView user={user} />}
              {currentNav.id === 'finance' && <FinanceView user={user} />}
              {currentNav.id === 'settings' && <AdminSettingsView user={user} onUserRefresh={refreshMe} />}
            </motion.div>
          ) : (
            <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-2">
              <p className="text-sm font-semibold text-slate-900">Aucun menu attribué à votre profil</p>
              <p className="text-xs text-slate-500">
                Contactez un administrateur pour attribuer des menus à votre fonction dans l&apos;onglet Fonctions &amp; Menus.
              </p>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
