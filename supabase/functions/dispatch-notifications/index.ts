// Supabase Edge Function: dispatch-notifications
// Processes queued & due-retry rows from `notification_logs` via Email (Resend),
// SMS (Twilio), and WhatsApp Business Cloud API.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY");
const EMAIL_FROM = Deno.env.get("NOTIFICATION_FROM_EMAIL") ?? "HostelHub <noreply@hostelhub.app>";
const TWILIO_SID = Deno.env.get("TWILIO_ACCOUNT_SID");
const TWILIO_TOKEN = Deno.env.get("TWILIO_AUTH_TOKEN");
const TWILIO_FROM = Deno.env.get("TWILIO_FROM_NUMBER");
const WA_TOKEN = Deno.env.get("WHATSAPP_ACCESS_TOKEN");
const WA_PHONE_ID = Deno.env.get("WHATSAPP_PHONE_NUMBER_ID");

async function sendEmail(to: string, subject: string, body: string): Promise<string> {
  if (!RESEND_API_KEY) throw new Error("RESEND_API_KEY is not configured");
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: EMAIL_FROM, to: [to], subject, text: body }),
  });
  const json = await res.json();
  if (!res.ok) throw new Error(json?.message ?? `Email HTTP ${res.status}`);
  return json.id ?? "resend_ok";
}

async function sendSms(to: string, body: string): Promise<string> {
  if (!TWILIO_SID || !TWILIO_TOKEN || !TWILIO_FROM) throw new Error("Twilio SMS secrets are not configured");
  const auth = btoa(`${TWILIO_SID}:${TWILIO_TOKEN}`);
  const form = new URLSearchParams({ To: to, From: TWILIO_FROM, Body: body });
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${TWILIO_SID}/Messages.json`, {
    method: "POST",
    headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: form.toString(),
  });
  const json = await res.json();
  if (!res.ok) throw new Error(json?.message ?? `SMS HTTP ${res.status}`);
  return json.sid ?? "twilio_ok";
}

async function sendWhatsApp(to: string, body: string): Promise<string> {
  if (!WA_TOKEN || !WA_PHONE_ID) throw new Error("WhatsApp Business API secrets are not configured");
  const res = await fetch(`https://graph.facebook.com/v20.0/${WA_PHONE_ID}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${WA_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      to: to.replace(/[^\d]/g, ""),
      type: "text",
      text: { body },
    }),
  });
  const json = await res.json();
  if (!res.ok) throw new Error(json?.error?.message ?? `WhatsApp HTTP ${res.status}`);
  return json?.messages?.[0]?.id ?? "wa_ok";
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  const admin = createClient(SUPABASE_URL, SERVICE_KEY);

  // First run scheduled event checks so due reminders are queued
  await admin.rpc("process_notifications_and_automations");

  const nowIso = new Date().toISOString();
  const { data: logs, error } = await admin
    .from("notification_logs")
    .select("*")
    .in("channel", ["email", "sms", "whatsapp"])
    .or(`status.eq.queued,and(status.eq.retrying,next_retry_at.lte.${nowIso})`)
    .order("created_at", { ascending: true })
    .limit(50);

  if (error) return Response.json({ error: error.message }, { status: 500 });

  let sent = 0;
  let failed = 0;

  for (const log of logs ?? []) {
    const payload = (log.payload ?? {}) as { title?: string; body?: string };
    const title = payload.title ?? "HostelHub Notification";
    const body = payload.body ?? "";
    const to = log.recipient_address;

    try {
      if (!to) throw new Error("No recipient address on file");
      let providerId = "";
      if (log.channel === "email") providerId = await sendEmail(to, title, body);
      else if (log.channel === "sms") providerId = await sendSms(to, `${title}: ${body}`);
      else if (log.channel === "whatsapp") providerId = await sendWhatsApp(to, `*${title}*\n${body}`);

      await admin.rpc("record_notification_delivery", {
        p_log_id: log.id,
        p_success: true,
        p_provider_message_id: providerId,
      });
      sent++;
    } catch (err) {
      await admin.rpc("record_notification_delivery", {
        p_log_id: log.id,
        p_success: false,
        p_error: (err as Error).message,
      });
      failed++;
    }
  }

  return Response.json({ processed: (logs ?? []).length, sent, failed });
});
