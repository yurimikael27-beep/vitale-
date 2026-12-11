import React, { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import {
  BarChart3,
  CalendarDays,
  ClipboardList,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  Percent,
  Settings,
  Stethoscope,
  UserCheck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import {
  auth,
  authFetch,
  getStaffSessionToken,
  logOut,
} from './lib/firebase.ts';
import { ROLE_LABELS } from './lib/formatters.ts';
import type {
  Appointment,
  AuthUser,
  ClinicSettings,
  NavSection,
} from './types/clinic.ts';
import { LoginView } from './components/LoginView.tsx';
import { FeedbackBanner, LoadingRows } from './components/UI.tsx';
import { DashboardPage } from './pages/DashboardPage.tsx';
import { AgendaPage } from './pages/AgendaPage.tsx';
import { PatientsPage } from './pages/PatientsPage.tsx';
import { DentistsPage } from './pages/DentistsPage.tsx';
import { ProceduresPage } from './pages/ProceduresPage.tsx';
import { TreatmentsPage } from './pages/TreatmentsPage.tsx';
import { FinancePage } from './pages/FinancePage.tsx';
import { CommissionsPage } from './pages/CommissionsPage.tsx';
import { ReportsPage } from './pages/ReportsPage.tsx';
import { WhatsAppPage } from './pages/WhatsAppPage.tsx';
import { SettingsPage } from './pages/SettingsPage.tsx';

interface NavItem {
  id: NavSection;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  visible: (u: AuthUser) => boolean;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, visible: () => true },
  { id: 'agenda', label: 'Agenda', icon: CalendarDays, visible: () => true },
  { id: 'pacientes', label: 'Pacientes', icon: Users, visible: () => true },
  { id: 'dentistas', label: 'Dentistas', icon: UserCheck, visible: () => true },
  { id: 'procedimentos', label: 'Procedimentos', icon: ClipboardList, visible: () => true },
  { id: 'atendimentos', label: 'Atendimentos', icon: Stethoscope, visible: () => true },
  {
    id: 'financeiro',
    label: 'Financeiro',
    icon: Wallet,
    visible: (u) => u.role === 'admin' || (u.role === 'recepcao' && u.permissions.viewFinancials),
  },
  {
    id: 'comissoes',
    label: 'Comissões',
    icon: Percent,
    visible: (u) =>
      u.role === 'admin' ||
      u.role === 'dentista' ||
      (u.role === 'recepcao' && u.permissions.viewFinancials),
  },
  {
    id: 'relatorios',
    label: 'Relatórios',
    icon: BarChart3,
    visible: (u) =>
      u.role === 'admin' ||
      u.role === 'dentista' ||
      (u.role === 'recepcao' && u.permissions.viewReports),
  },
  {
    id: 'whatsapp',
    label: 'Central WhatsApp',
    icon: MessageSquare,
    visible: (u) => u.role === 'admin' || u.role === 'recepcao',
  },
  {
    id: 'configuracoes',
    label: 'Configurações',
    icon: Settings,
    visible: (u) => u.role === 'admin',
  },
];

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [clinic, setClinic] = useState<ClinicSettings | null>(null);
  const [authError, setAuthError] = useState('');
  const [activeSection, setActiveSection] = useState<NavSection>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [prefillAppointment, setPrefillAppointment] = useState<Appointment | null>(null);

  const syncSessionProfile = useCallback(async () => {
    setAuthError('');
    try {
      const res = await authFetch('/api/auth/me');
      const data = (await res.json()) as {
        user?: AuthUser;
        clinic?: ClinicSettings;
        error?: string;
      };
      if (!res.ok || !data.user) {
        setAuthUser(null);
        setAuthError(data.error || 'Acesso não autorizado.');
        return;
      }
      setAuthUser(data.user);
      setClinic(data.clinic || null);
    } catch {
      setAuthUser(null);
    }
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (fbUser || getStaffSessionToken()) {
        await syncSessionProfile();
      } else {
        setAuthUser(null);
      }
      setAuthReady(true);
    });
    return () => unsub();
  }, [syncSessionProfile]);

  const handleLogout = async () => {
    await logOut();
    setAuthUser(null);
    setActiveSection('dashboard');
  };

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F7F8F6] p-6">
        <div className="w-full max-w-md">
          <LoadingRows rows={3} />
        </div>
      </div>
    );
  }

  if (!authUser) {
    return (
      <div>
        {authError && (
          <div className="fixed top-4 right-4 z-50 max-w-md">
            <FeedbackBanner
              type="error"
              message={authError}
              onClose={() => setAuthError('')}
            />
          </div>
        )}
        <LoginView onStaffSignedIn={syncSessionProfile} />
      </div>
    );
  }

  const allowedNav = NAV_ITEMS.filter((item) => item.visible(authUser));
  const currentNav =
    allowedNav.find((n) => n.id === activeSection) || allowedNav[0];

  const handleStartTreatment = (appt: Appointment) => {
    setPrefillAppointment(appt);
    setActiveSection('atendimentos');
  };

  const sidebarContent = (
    <div className="flex flex-col h-full bg-[#0B3B2E] text-white">
      {/* Brand Lockup */}
      <div className="px-6 py-5 border-b border-white/10 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg border border-[#C59B43]/60 bg-[#0F4C3A] flex items-center justify-center shrink-0">
            <svg
              viewBox="0 0 24 24"
              className="w-4 h-4 text-[#C59B43]"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
            >
              <path d="M7 4c-2.2 0-3.5 1.8-3.5 4.2 0 3.2 1.8 6.8 2.8 10.2.3 1.1 1.4 1.6 2.2.8l1.6-2.2c.9-1.2 2.9-1.2 3.8 0l1.6 2.2c.8.8 1.9.3 2.2-.8 1-3.4 2.8-7 2.8-10.2C20.5 5.8 19.2 4 17 4c-1.8 0-3.2 1.1-5 1.1S8.8 4 7 4z" />
            </svg>
          </div>
          <div>
            <span className="font-serif text-xl font-bold tracking-tight block leading-none">
              Vitale
            </span>
            <span className="text-[11px] text-[#C59B43] tracking-wide">
              Clínica Integrada
            </span>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="lg:hidden p-1.5 text-white/70 hover:text-white"
          aria-label="Fechar menu"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Navigation */}
      <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
        {allowedNav.map((item) => {
          const Icon = item.icon;
          const active = currentNav.id === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setActiveSection(item.id);
                setMobileMenuOpen(false);
              }}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 text-sm rounded-lg transition-colors whitespace-nowrap ${
                active
                  ? 'bg-[#0F4C3A] text-white font-medium border border-[#C59B43]/40'
                  : 'text-white/75 hover:text-white hover:bg-white/5'
              }`}
            >
              <Icon
                className={`w-4 h-4 shrink-0 ${
                  active ? 'text-[#C59B43]' : 'text-white/60'
                }`}
              />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* User Footer */}
      <div className="p-4 border-t border-white/10">
        <div className="mb-3">
          <p className="text-sm font-medium text-white truncate">{authUser.name}</p>
          <p className="text-xs text-[#C59B43]">
            {ROLE_LABELS[authUser.role] || authUser.role}
          </p>
        </div>
        <button
          type="button"
          onClick={handleLogout}
          className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-white/85 bg-white/10 hover:bg-white/15 rounded-lg transition-colors"
        >
          <LogOut className="w-3.5 h-3.5" />
          Encerrar Sessão
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#F7F8F6] text-[#11221C]">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-64 h-full">{sidebarContent}</div>
          <div
            className="flex-1 bg-black/40"
            onClick={() => setMobileMenuOpen(false)}
          />
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-16 bg-white border-b border-[#E4E8E5] px-4 sm:px-8 flex items-center justify-between gap-8 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 -ml-2 text-[#11221C] hover:bg-[#F3F5F2] rounded-lg"
              aria-label="Abrir menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm truncate">
              <span className="text-[#6B7B75] hidden sm:inline whitespace-nowrap">
                {clinic?.clinicName || 'Vitale Clínica Integrada'}
              </span>
              <span className="text-[#CBD5D0] hidden sm:inline">/</span>
              <h1 className="font-semibold text-[#11221C] whitespace-nowrap">
                {currentNav.label}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {currentNav.id !== 'agenda' && (
              <button
                type="button"
                onClick={() => setActiveSection('agenda')}
                className="px-3.5 py-2 text-xs font-medium text-white bg-[#0F4C3A] hover:bg-[#145D47] rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                Abrir Agenda
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-8 max-w-[1440px] w-full mx-auto">
          {currentNav.id === 'dashboard' && (
            <DashboardPage user={authUser} onNavigate={setActiveSection} />
          )}
          {currentNav.id === 'agenda' && (
            <AgendaPage
              user={authUser}
              onStartTreatmentFromAppointment={handleStartTreatment}
            />
          )}
          {currentNav.id === 'pacientes' && <PatientsPage user={authUser} />}
          {currentNav.id === 'dentistas' && <DentistsPage user={authUser} />}
          {currentNav.id === 'procedimentos' && <ProceduresPage user={authUser} />}
          {currentNav.id === 'atendimentos' && (
            <TreatmentsPage
              user={authUser}
              clinic={clinic}
              prefillAppointment={prefillAppointment}
              onClearPrefill={() => setPrefillAppointment(null)}
            />
          )}
          {currentNav.id === 'financeiro' && (
            <FinancePage user={authUser} clinic={clinic} />
          )}
          {currentNav.id === 'comissoes' && <CommissionsPage user={authUser} />}
          {currentNav.id === 'relatorios' && <ReportsPage user={authUser} />}
          {currentNav.id === 'whatsapp' && (
            <WhatsAppPage onNavigate={setActiveSection} />
          )}
          {currentNav.id === 'configuracoes' && (
            <SettingsPage onClinicUpdated={syncSessionProfile} />
          )}
        </main>
      </div>
    </div>
  );
}
