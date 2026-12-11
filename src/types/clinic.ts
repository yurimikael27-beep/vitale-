export type UserRole = 'admin' | 'recepcao' | 'dentista';

export interface UserPermissions {
  viewFinancials: boolean;
  editFinancials: boolean;
  viewReports: boolean;
  manageSettings: boolean;
}

export interface AuthUser {
  id: number;
  uid: string | null;
  name: string;
  email: string;
  role: UserRole;
  permissions: UserPermissions;
  dentistId: number | null;
  active: boolean;
}

export interface WorkDaySchedule {
  day: string;
  label: string;
  enabled: boolean;
  start: string;
  end: string;
}

export interface ClinicSettings {
  id: number;
  clinicName: string;
  cnpj: string | null;
  phone: string | null;
  whatsappNumber: string | null;
  email: string | null;
  address: string | null;
  openingHours: WorkDaySchedule[];
  paymentMethods: string[];
  reminderFirstHours: number;
  reminderSecondHours: number;
  reminderTemplateFirst: string;
  reminderTemplateSecond: string;
  declineStatusTarget: string;
  whatsappCoexistenceVerified: boolean;
}

export interface Patient {
  id: number;
  fullName: string;
  cpf: string;
  birthDate: string | null;
  phone: string;
  whatsapp: string | null;
  email: string | null;
  address: string | null;
  allergies: string | null;
  notes: string | null;
  active: boolean;
  createdAt: string;
}

export interface Dentist {
  id: number;
  fullName: string;
  cpf: string;
  cro: string;
  specialty: string;
  phone: string;
  email: string | null;
  workSchedule: WorkDaySchedule[];
  commissionPercent: string;
  active: boolean;
  createdAt: string;
}

export interface Procedure {
  id: number;
  name: string;
  category: string;
  billingScope: 'particular' | 'convenio';
  insurancePlan: string | null;
  tussCode: string | null;
  region: string | null;
  preApproved: boolean | null;
  requirements: string | null;
  longevity: string | null;
  description: string | null;
  defaultPriceCents: number;
  convenioPriceCents: number | null;
  estimatedDurationMin: number;
  commissionPercentOverride: string | null;
  active: boolean;
}

export type AppointmentStatus =
  | 'agendada'
  | 'confirmada'
  | 'em_atendimento'
  | 'concluida'
  | 'cancelada'
  | 'nao_compareceu'
  | 'aguardando_remarcacao';

export interface Appointment {
  id: number;
  patientId: number;
  dentistId: number;
  procedureId: number | null;
  date: string;
  startTime: string;
  endTime: string;
  durationMin: number;
  status: AppointmentStatus;
  attendanceType: 'particular' | 'convenio';
  insurancePlan: string | null;
  notes: string | null;
  confirmedAt: string | null;
  confirmationSource: string | null;
  patientName: string;
  patientPhone?: string;
  dentistName: string;
  dentistSpecialty?: string;
  procedureName: string;
}

export interface TreatmentItem {
  id: number;
  treatmentId: number;
  procedureId: number;
  executingDentistId: number;
  quantity: number;
  chargedCents: number;
  commissionRateSnapshot: string;
  notes: string | null;
  procedureName: string;
  executingDentistName: string;
}

export interface Treatment {
  id: number;
  patientId: number;
  executingDentistId: number;
  appointmentId: number | null;
  treatmentDate: string;
  attendanceType: 'particular' | 'convenio';
  insurancePlan: string | null;
  totalCents: number;
  paymentMethod: string;
  installments: number;
  notes: string | null;
  patientName: string;
  executingDentistName: string;
  receivableId: number | null;
  paidCents: number;
  pendingCents: number;
  paymentStatus: string;
  items: TreatmentItem[];
}

export interface ReceivableInstallment {
  id: number;
  receivableId: number;
  installmentNumber: number;
  amountCents: number;
  paidCents: number;
  dueDate: string;
  status: 'pendente' | 'parcial' | 'pago';
}

export interface PaymentRecord {
  id: number;
  receivableId: number;
  installmentId: number | null;
  patientId: number;
  amountCents: number;
  paymentDate: string;
  paymentMethod: string;
  notes: string | null;
}

export interface AccountReceivable {
  id: number;
  patientId: number;
  treatmentId: number | null;
  description: string;
  billingType: 'particular' | 'convenio';
  insurancePlan: string | null;
  totalCents: number;
  paidCents: number;
  pendingCents: number;
  dueDate: string;
  paymentMethod: string;
  installmentsCount: number;
  status: string;
  displayStatus: string;
  patientName: string;
  patientCpf: string;
  installments: ReceivableInstallment[];
  payments: PaymentRecord[];
}

export interface AccountPayable {
  id: number;
  description: string;
  category: string;
  supplier: string;
  amountCents: number;
  dueDate: string;
  paidDate: string | null;
  status: string;
  displayStatus: string;
  notes: string | null;
}

export interface CashflowTransaction {
  id: number;
  type: 'entrada' | 'saida';
  category: string;
  description: string;
  billingType: 'particular' | 'convenio';
  insurancePlan: string | null;
  amountCents: number;
  transactionDate: string;
  paymentMethod: string | null;
}

export interface CommissionRecord {
  id: number;
  dentistId: number;
  treatmentId: number;
  treatmentItemId: number | null;
  paymentId: number;
  baseReceivedCents: number;
  commissionRate: string;
  commissionAmountCents: number;
  status: 'pendente' | 'pago';
  paidDate: string | null;
  notes: string | null;
  dentistName: string;
  patientName: string;
  procedureName: string;
  paymentDate: string;
  paymentMethod: string;
}

export interface CommissionDentistSummary {
  dentistId: number;
  dentistName: string;
  specialty: string;
  pendingCents: number;
  paidCents: number;
  baseReceivedCents: number;
  count: number;
}

export type NavSection =
  | 'dashboard'
  | 'agenda'
  | 'pacientes'
  | 'dentistas'
  | 'procedimentos'
  | 'atendimentos'
  | 'financeiro'
  | 'comissoes'
  | 'relatorios'
  | 'whatsapp'
  | 'configuracoes';
