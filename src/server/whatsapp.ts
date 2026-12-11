import { and, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  appointments,
  clinicSettings,
  integrationLogs,
  patients,
  whatsappMessages,
} from '../db/schema.ts';

export interface WhatsAppConfigStatus {
  configured: boolean;
  hasAccessToken: boolean;
  hasPhoneNumberId: boolean;
  hasWebhookVerifyToken: boolean;
  coexistenceVerified: boolean;
  statusLabel: string;
  checklist: {
    id: string;
    label: string;
    ready: boolean;
    detail: string;
  }[];
}

export async function getWhatsAppConfigStatus(): Promise<WhatsAppConfigStatus> {
  const hasAccessToken = Boolean(process.env['WHATSAPP_CLOUD_ACCESS_TOKEN']?.trim());
  const hasPhoneNumberId = Boolean(process.env['WHATSAPP_PHONE_NUMBER_ID']?.trim());
  const hasWebhookVerifyToken = Boolean(process.env['WHATSAPP_WEBHOOK_VERIFY_TOKEN']?.trim());

  const [settings] = await db.select().from(clinicSettings).limit(1);
  const coexistenceVerified = settings?.whatsappCoexistenceVerified ?? false;

  const configured =
    hasAccessToken && hasPhoneNumberId && hasWebhookVerifyToken && coexistenceVerified;

  return {
    configured,
    hasAccessToken,
    hasPhoneNumberId,
    hasWebhookVerifyToken,
    coexistenceVerified,
    statusLabel: configured ? 'Configurada' : 'Não configurada',
    checklist: [
      {
        id: 'token',
        label: 'Token de acesso Meta Cloud API (WHATSAPP_CLOUD_ACCESS_TOKEN)',
        ready: hasAccessToken,
        detail: hasAccessToken
          ? 'Variável de ambiente configurada no servidor.'
          : 'Aguardando definição nos segredos do servidor.',
      },
      {
        id: 'phone_id',
        label: 'ID do número WhatsApp Business (WHATSAPP_PHONE_NUMBER_ID)',
        ready: hasPhoneNumberId,
        detail: hasPhoneNumberId
          ? 'ID do número informado no servidor.'
          : 'Aguardando ID oficial da Meta.',
      },
      {
        id: 'webhook',
        label: 'Token de verificação do Webhook (WHATSAPP_WEBHOOK_VERIFY_TOKEN)',
        ready: hasWebhookVerifyToken,
        detail: hasWebhookVerifyToken
          ? 'Webhook pronto para assinatura da Meta.'
          : 'Aguardando configuração de verificação.',
      },
      {
        id: 'coexistence',
        label: 'Compatibilidade de Coexistência verificada',
        ready: coexistenceVerified,
        detail: coexistenceVerified
          ? 'Verificação confirmada nas configurações da clínica.'
          : 'Obrigatório validar antes de vincular o número atual da clínica.',
      },
    ],
  };
}

export function renderReminderTemplate(
  template: string,
  patientName: string,
  dateStr: string,
  timeStr: string
): string {
  const [y, m, d] = dateStr.split('-');
  const formattedDate = y && m && d ? `${d}/${m}/${y}` : dateStr;
  return template
    .replaceAll('[NOME DO PACIENTE]', patientName)
    .replaceAll('[DATA]', formattedDate)
    .replaceAll('[HORÁRIO]', timeStr);
}

export function interpretPatientReply(text: string): 'confirm' | 'decline' | 'unknown' {
  const normalized = text
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  if (
    normalized === 'confirmar presenca' ||
    normalized === 'confirmar' ||
    normalized === 'confirmo' ||
    normalized === 'sim' ||
    normalized === 'confirmado' ||
    normalized === 'ok' ||
    normalized.includes('confirmo') ||
    normalized.includes('vou sim')
  ) {
    return 'confirm';
  }

  if (
    normalized === 'nao poderei comparecer' ||
    normalized === 'nao' ||
    normalized.includes('nao poderei') ||
    normalized.includes('nao vou') ||
    normalized.includes('cancelar') ||
    normalized.includes('remarcar')
  ) {
    return 'decline';
  }

  return 'unknown';
}

export async function dispatchMetaWhatsAppMessage(params: {
  toPhone: string;
  bodyText: string;
}): Promise<{ ok: boolean; providerMessageId?: string; error?: string }> {
  const accessToken = process.env['WHATSAPP_CLOUD_ACCESS_TOKEN']?.trim();
  const phoneNumberId = process.env['WHATSAPP_PHONE_NUMBER_ID']?.trim();

  if (!accessToken || !phoneNumberId) {
    return {
      ok: false,
      error:
        'Integração WhatsApp Business Cloud API não configurada. Credenciais Meta ausentes no servidor.',
    };
  }

  const cleanPhone = params.toPhone.replace(/\D/g, '');
  const internationalPhone = cleanPhone.startsWith('55') ? cleanPhone : `55${cleanPhone}`;

  try {
    const response = await fetch(
      `https://graph.facebook.com/v21.0/${encodeURIComponent(phoneNumberId)}/messages`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          to: internationalPhone,
          type: 'interactive',
          interactive: {
            type: 'button',
            body: { text: params.bodyText },
            action: {
              buttons: [
                {
                  type: 'reply',
                  reply: { id: 'CONFIRMAR_PRESENCA', title: 'CONFIRMAR PRESENÇA' },
                },
                {
                  type: 'reply',
                  reply: { id: 'NAO_PODEREI_COMPARECER', title: 'NÃO PODEREI IR' },
                },
              ],
            },
          },
        }),
      }
    );

    const data = (await response.json()) as {
      messages?: { id: string }[];
      error?: { message: string };
    };

    if (!response.ok) {
      return {
        ok: false,
        error: data.error?.message || `Erro HTTP ${response.status} na Meta Cloud API.`,
      };
    }

    return {
      ok: true,
      providerMessageId: data.messages?.[0]?.id,
    };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : 'Erro de rede ao contactar Meta Cloud API.',
    };
  }
}

export async function processInboundWhatsAppReply(params: {
  phone: string;
  text: string;
  appointmentId?: number;
}) {
  const cleanDigits = params.phone.replace(/\D/g, '');
  const intent = interpretPatientReply(params.text);

  const [settings] = await db.select().from(clinicSettings).limit(1);
  const declineTarget = settings?.declineStatusTarget || 'aguardando_remarcacao';

  let targetAppointment = null;

  if (params.appointmentId) {
    const found = await db
      .select()
      .from(appointments)
      .where(eq(appointments.id, params.appointmentId))
      .limit(1);
    targetAppointment = found[0] ?? null;
  } else {
    const allPatients = await db.select().from(patients);
    const matchingPatient = allPatients.find((p) => {
      const pPhone = (p.whatsapp || p.phone).replace(/\D/g, '');
      return cleanDigits.endsWith(pPhone) || pPhone.endsWith(cleanDigits);
    });

    if (matchingPatient) {
      const upcoming = await db
        .select()
        .from(appointments)
        .where(
          and(
            eq(appointments.patientId, matchingPatient.id),
            eq(appointments.status, 'agendada')
          )
        )
        .limit(1);
      targetAppointment = upcoming[0] ?? null;
    }
  }

  if (!targetAppointment) {
    await db.insert(integrationLogs).values({
      integration: 'whatsapp_cloud_api',
      eventType: 'inbound_unmatched',
      status: 'ignored',
      payload: { phone: params.phone, text: params.text },
    });
    return { matched: false, intent };
  }

  const now = new Date();

  if (intent === 'confirm') {
    await db
      .update(appointments)
      .set({
        status: 'confirmada',
        confirmedAt: now,
        confirmationSource: 'whatsapp',
        updatedAt: now,
      })
      .where(eq(appointments.id, targetAppointment.id));

    await db.insert(whatsappMessages).values({
      appointmentId: targetAppointment.id,
      patientId: targetAppointment.patientId,
      phone: params.phone,
      direction: 'inbound',
      reminderType: 'reply',
      messageBody: params.text,
      status: 'confirmada',
      respondedAt: now,
      responseText: params.text,
    });
  } else if (intent === 'decline') {
    await db
      .update(appointments)
      .set({
        status: declineTarget,
        updatedAt: now,
      })
      .where(eq(appointments.id, targetAppointment.id));

    await db.insert(whatsappMessages).values({
      appointmentId: targetAppointment.id,
      patientId: targetAppointment.patientId,
      phone: params.phone,
      direction: 'inbound',
      reminderType: 'reply',
      messageBody: params.text,
      status: 'recusada',
      respondedAt: now,
      responseText: params.text,
    });
  }

  await db.insert(integrationLogs).values({
    integration: 'whatsapp_cloud_api',
    eventType: `inbound_${intent}`,
    status: 'processed',
    payload: {
      appointmentId: targetAppointment.id,
      intent,
      text: params.text,
    },
  });

  return { matched: true, intent, appointmentId: targetAppointment.id };
}
