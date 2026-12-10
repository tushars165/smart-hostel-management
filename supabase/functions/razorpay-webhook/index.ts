// Supabase Edge Function: razorpay-webhook
// Verifies x-razorpay-signature (HMAC-SHA256) and settles invoices or subscriptions idempotently.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const WEBHOOK_SECRET = Deno.env.get("RAZORPAY_WEBHOOK_SECRET");

async function verifyWebhookHmac(rawBody: string, signature: string, secret: string): Promise<boolean> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sigBuf = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(rawBody));
  const hex = Array.from(new Uint8Array(sigBuf)).map((b) => b.toString(16).padStart(2, "0")).join("");
  return hex === signature.toLowerCase().trim();
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  if (!WEBHOOK_SECRET) return Response.json({ error: "RAZORPAY_WEBHOOK_SECRET not configured" }, { status: 500 });

  const rawBody = await req.text();
  const signature = req.headers.get("x-razorpay-signature") ?? "";
  if (!(await verifyWebhookHmac(rawBody, signature, WEBHOOK_SECRET))) {
    return Response.json({ error: "Invalid webhook signature" }, { status: 401 });
  }

  const event = JSON.parse(rawBody);
  if (event?.event !== "payment.captured" && event?.event !== "order.paid") {
    return Response.json({ ignored: true, event: event?.event });
  }

  const payment = event?.payload?.payment?.entity;
  if (!payment?.order_id || !payment?.id) {
    return Response.json({ error: "Missing order_id or payment id" }, { status: 400 });
  }

  const admin = createClient(SUPABASE_URL, SERVICE_KEY);
  const { data, error } = await admin.rpc("process_razorpay_capture", {
    p_provider_order_id: payment.order_id,
    p_provider_payment_id: payment.id,
    p_signature: signature,
    p_webhook_payload: event,
  });

  if (error) return Response.json({ error: error.message }, { status: 400 });
  return Response.json(data);
});
