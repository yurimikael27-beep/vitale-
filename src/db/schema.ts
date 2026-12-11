import { relations } from 'drizzle-orm';
import {
  boolean,
  integer,
  jsonb,
  numeric,
  pgTable,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

export type UserRole = 'admin' | 'recepcao' | 'dentista';

export interface UserPermissions {
  viewFinancials?: boolean;
  editFinancials?: boolean;
  viewReports?: boolean;
  manageSettings?: boolean;
}

export interface WorkDaySchedule {
  day: string;
  label: string;
  enabled: boolean;
  start: string;
  end: string;
}

export interface BudgetItem {
  procedureId: number;
  procedureName: string;
  quantity: number;
  unitPriceCents: number;
}

export const dentists = pgTable('dentists', {
  id: serial('id').primaryKey(),
  fullName: text('full_name').notNull(),
  cpf: text('cpf').notNull().unique(),
  cro: text('cro').notNull().unique(),
  specialty: text('specialty').notNull(),
  phone: text('phone').notNull(),
  email: text('email'),
  workSchedule: jsonb('work_schedule').$type<WorkDaySchedule[]>().notNull().default([]),
  commissionPercent: numeric('commission_percent', { precision: 5, scale: 2 })
    .notNull()
    .default('40.00'),
  active: boolean('active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').unique(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash'),
  role: text('role').$type<UserRole>().notNull().default('recepcao'),
  permissions: jsonb('permissions').$type<UserPermissions>().notNull().default({}),
  dentistId: integer('dentist_id').references(() => dentists.id, { onDelete: 'set null' }),
  active: boolean('active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const clinicSettings = pgTable('clinic_settings', {
  id: serial('id').primaryKey(),
  clinicName: text('clinic_name').notNull().default('Vitale Clínica Integrada'),
  cnpj: text('cnpj').default(''),
  phone: text('phone').default(''),
  whatsappNumber: text('whatsapp_number').default(''),
  email: text('email').default(''),
  address: text('address').default(''),
  openingHours: jsonb('opening_hours').$type<WorkDaySchedule[]>().notNull().default([]),
  paymentMethods: jsonb('payment_methods').$type<string[]>().notNull().default([
    'Pix',
    'Cartão de Crédito',
    'Cartão de Débito',
    'Dinheiro',
    'Transferência',
    'Convênio Hapvida',
  ]),
  reminderFirstHours: integer('reminder_first_hours').notNull().default(24),
  reminderSecondHours: integer('reminder_second_hours').notNull().default(2),
  reminderTemplateFirst: text('reminder_template_first')
    .notNull()
    .default(
      'Olá, [NOME DO PACIENTE]! Tudo bem? Estamos passando para lembrar que você tem uma consulta na Vitale Clínica Integrada.\n\nData: [DATA]\nHorário: [HORÁRIO]\n\nPor favor, confirme sua presença.'
    ),
  reminderTemplateSecond: text('reminder_template_second')
    .notNull()
    .default(
      'Olá, [NOME DO PACIENTE]! Sua consulta na Vitale Clínica Integrada é hoje às [HORÁRIO]. Confirma sua presença?'
    ),
  declineStatusTarget: text('decline_status_target').notNull().default('aguardando_remarcacao'),
  whatsappCoexistenceVerified: boolean('whatsapp_coexistence_verified').notNull().default(false),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const patients = pgTable('patients', {
  id: serial('id').primaryKey(),
  fullName: text('full_name').notNull(),
  cpf: text('cpf').notNull().unique(),
  birthDate: text('birth_date'),
  phone: text('phone').notNull(),
  whatsapp: text('whatsapp'),
  email: text('email'),
  address: text('address'),
  allergies: text('allergies'),
  notes: text('notes'),
  active: boolean('active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const procedures = pgTable('procedures', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  category: text('category').notNull(),
  billingScope: text('billing_scope').notNull().default('particular'),
  insurancePlan: text('insurance_plan'),
  tussCode: text('tuss_code'),
  region: text('region'),
  preApproved: boolean('pre_approved'),
  requirements: text('requirements'),
  longevity: text('longevity'),
  description: text('description'),
  defaultPriceCents: integer('default_price_cents').notNull(),
  convenioPriceCents: integer('convenio_price_cents'),
  estimatedDurationMin: integer('estimated_duration_min').notNull().default(45),
  commissionPercentOverride: numeric('commission_percent_override', { precision: 5, scale: 2 }),
  active: boolean('active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const appointments = pgTable('appointments', {
  id: serial('id').primaryKey(),
  patientId: integer('patient_id')
    .references(() => patients.id, { onDelete: 'restrict' })
    .notNull(),
  dentistId: integer('dentist_id')
    .references(() => dentists.id, { onDelete: 'restrict' })
    .notNull(),
  procedureId: integer('procedure_id').references(() => procedures.id, { onDelete: 'set null' }),
  date: text('date').notNull(),
  startTime: text('start_time').notNull(),
  endTime: text('end_time').notNull(),
  durationMin: integer('duration_min').notNull().default(45),
  status: text('status').notNull().default('agendada'),
  attendanceType: text('attendance_type').notNull().default('particular'),
  insurancePlan: text('insurance_plan'),
  notes: text('notes'),
  confirmedAt: timestamp('confirmed_at'),
  confirmationSource: text('confirmation_source'),
  createdByUserId: integer('created_by_user_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const patientBudgets = pgTable('patient_budgets', {
  id: serial('id').primaryKey(),
  patientId: integer('patient_id')
    .references(() => patients.id, { onDelete: 'cascade' })
    .notNull(),
  dentistId: integer('dentist_id')
    .references(() => dentists.id, { onDelete: 'restrict' })
    .notNull(),
  title: text('title').notNull(),
  items: jsonb('items').$type<BudgetItem[]>().notNull().default([]),
  totalCents: integer('total_cents').notNull(),
  status: text('status').notNull().default('pendente'),
  notes: text('notes'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const treatments = pgTable('treatments', {
  id: serial('id').primaryKey(),
  patientId: integer('patient_id')
    .references(() => patients.id, { onDelete: 'restrict' })
    .notNull(),
  executingDentistId: integer('executing_dentist_id')
    .references(() => dentists.id, { onDelete: 'restrict' })
    .notNull(),
  appointmentId: integer('appointment_id').references(() => appointments.id, {
    onDelete: 'set null',
  }),
  treatmentDate: text('treatment_date').notNull(),
  attendanceType: text('attendance_type').notNull().default('particular'),
  insurancePlan: text('insurance_plan'),
  totalCents: integer('total_cents').notNull(),
  paymentMethod: text('payment_method').notNull(),
  installments: integer('installments').notNull().default(1),
  notes: text('notes'),
  createdByUserId: integer('created_by_user_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const treatmentItems = pgTable('treatment_items', {
  id: serial('id').primaryKey(),
  treatmentId: integer('treatment_id')
    .references(() => treatments.id, { onDelete: 'cascade' })
    .notNull(),
  procedureId: integer('procedure_id')
    .references(() => procedures.id, { onDelete: 'restrict' })
    .notNull(),
  executingDentistId: integer('executing_dentist_id')
    .references(() => dentists.id, { onDelete: 'restrict' })
    .notNull(),
  quantity: integer('quantity').notNull().default(1),
  chargedCents: integer('charged_cents').notNull(),
  commissionRateSnapshot: numeric('commission_rate_snapshot', {
    precision: 5,
    scale: 2,
  }).notNull(),
  notes: text('notes'),
});

export const accountsReceivable = pgTable('accounts_receivable', {
  id: serial('id').primaryKey(),
  patientId: integer('patient_id')
    .references(() => patients.id, { onDelete: 'restrict' })
    .notNull(),
  treatmentId: integer('treatment_id').references(() => treatments.id, {
    onDelete: 'set null',
  }),
  description: text('description').notNull(),
  billingType: text('billing_type').notNull().default('particular'),
  insurancePlan: text('insurance_plan'),
  totalCents: integer('total_cents').notNull(),
  paidCents: integer('paid_cents').notNull().default(0),
  pendingCents: integer('pending_cents').notNull(),
  dueDate: text('due_date').notNull(),
  paymentMethod: text('payment_method').notNull(),
  installmentsCount: integer('installments_count').notNull().default(1),
  status: text('status').notNull().default('pendente'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const receivableInstallments = pgTable('receivable_installments', {
  id: serial('id').primaryKey(),
  receivableId: integer('receivable_id')
    .references(() => accountsReceivable.id, { onDelete: 'cascade' })
    .notNull(),
  installmentNumber: integer('installment_number').notNull(),
  amountCents: integer('amount_cents').notNull(),
  paidCents: integer('paid_cents').notNull().default(0),
  dueDate: text('due_date').notNull(),
  status: text('status').notNull().default('pendente'),
});

export const payments = pgTable('payments', {
  id: serial('id').primaryKey(),
  receivableId: integer('receivable_id')
    .references(() => accountsReceivable.id, { onDelete: 'restrict' })
    .notNull(),
  installmentId: integer('installment_id').references(() => receivableInstallments.id, {
    onDelete: 'set null',
  }),
  patientId: integer('patient_id')
    .references(() => patients.id, { onDelete: 'restrict' })
    .notNull(),
  amountCents: integer('amount_cents').notNull(),
  paymentDate: text('payment_date').notNull(),
  paymentMethod: text('payment_method').notNull(),
  notes: text('notes'),
  recordedByUserId: integer('recorded_by_user_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const accountsPayable = pgTable('accounts_payable', {
  id: serial('id').primaryKey(),
  description: text('description').notNull(),
  category: text('category').notNull(),
  supplier: text('supplier').notNull(),
  amountCents: integer('amount_cents').notNull(),
  dueDate: text('due_date').notNull(),
  paidDate: text('paid_date'),
  status: text('status').notNull().default('pendente'),
  notes: text('notes'),
  createdByUserId: integer('created_by_user_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const commissions = pgTable('commissions', {
  id: serial('id').primaryKey(),
  dentistId: integer('dentist_id')
    .references(() => dentists.id, { onDelete: 'restrict' })
    .notNull(),
  treatmentId: integer('treatment_id')
    .references(() => treatments.id, { onDelete: 'cascade' })
    .notNull(),
  treatmentItemId: integer('treatment_item_id').references(() => treatmentItems.id, {
    onDelete: 'set null',
  }),
  paymentId: integer('payment_id')
    .references(() => payments.id, { onDelete: 'cascade' })
    .notNull(),
  baseReceivedCents: integer('base_received_cents').notNull(),
  commissionRate: numeric('commission_rate', { precision: 5, scale: 2 }).notNull(),
  commissionAmountCents: integer('commission_amount_cents').notNull(),
  status: text('status').notNull().default('pendente'),
  paidDate: text('paid_date'),
  notes: text('notes'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const financialTransactions = pgTable('financial_transactions', {
  id: serial('id').primaryKey(),
  type: text('type').notNull(),
  category: text('category').notNull(),
  description: text('description').notNull(),
  billingType: text('billing_type').notNull().default('particular'),
  insurancePlan: text('insurance_plan'),
  amountCents: integer('amount_cents').notNull(),
  transactionDate: text('transaction_date').notNull(),
  paymentMethod: text('payment_method'),
  paymentId: integer('payment_id').references(() => payments.id, { onDelete: 'set null' }),
  payableId: integer('payable_id').references(() => accountsPayable.id, { onDelete: 'set null' }),
  commissionId: integer('commission_id').references(() => commissions.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const whatsappMessages = pgTable('whatsapp_messages', {
  id: serial('id').primaryKey(),
  appointmentId: integer('appointment_id').references(() => appointments.id, {
    onDelete: 'set null',
  }),
  patientId: integer('patient_id')
    .references(() => patients.id, { onDelete: 'cascade' })
    .notNull(),
  phone: text('phone').notNull(),
  direction: text('direction').notNull().default('outbound'),
  reminderType: text('reminder_type').notNull().default('24h'),
  messageBody: text('message_body').notNull(),
  status: text('status').notNull().default('pendente_configuracao'),
  providerMessageId: text('provider_message_id'),
  retryCount: integer('retry_count').notNull().default(0),
  errorMessage: text('error_message'),
  scheduledFor: timestamp('scheduled_for'),
  sentAt: timestamp('sent_at'),
  respondedAt: timestamp('responded_at'),
  responseText: text('response_text'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const integrationLogs = pgTable('integration_logs', {
  id: serial('id').primaryKey(),
  integration: text('integration').notNull(),
  eventType: text('event_type').notNull(),
  status: text('status').notNull(),
  payload: jsonb('payload').$type<Record<string, unknown>>().default({}),
  errorMessage: text('error_message'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const auditLogs = pgTable('audit_logs', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  userEmail: text('user_email'),
  userRole: text('user_role'),
  action: text('action').notNull(),
  entity: text('entity').notNull(),
  entityId: text('entity_id'),
  details: jsonb('details').$type<Record<string, unknown>>().default({}),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const usersRelations = relations(users, ({ one }) => ({
  dentist: one(dentists, {
    fields: [users.dentistId],
    references: [dentists.id],
  }),
}));

export const treatmentRelations = relations(treatments, ({ one, many }) => ({
  patient: one(patients, {
    fields: [treatments.patientId],
    references: [patients.id],
  }),
  executingDentist: one(dentists, {
    fields: [treatments.executingDentistId],
    references: [dentists.id],
  }),
  items: many(treatmentItems),
}));

export const treatmentItemRelations = relations(treatmentItems, ({ one }) => ({
  treatment: one(treatments, {
    fields: [treatmentItems.treatmentId],
    references: [treatments.id],
  }),
  procedure: one(procedures, {
    fields: [treatmentItems.procedureId],
    references: [procedures.id],
  }),
  executingDentist: one(dentists, {
    fields: [treatmentItems.executingDentistId],
    references: [dentists.id],
  }),
}));
