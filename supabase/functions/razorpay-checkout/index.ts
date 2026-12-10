// Supabase Edge Function: razorpay-checkout
// Creates a verified payment order in `payment_orders` and registers it with Razorpay Orders API.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const RAZORPAY_KEY_ID = Deno.env.get("RAZORPAY_KEY_ID");
const RAZORPAY_KEY_SECRET = Deno.env.get("RAZORPAY_KEY_SECRET");

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405, headers: CORS });

  const authHeader = req.headers.get("Authorization") ?? "";
  const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: authHeader } },
  });

  const body = await req.json();
  const { data: order, error } = await userClient.rpc("create_razorpay_order", {
    p_org: body.organization_id,
    p_purpose: body.purpose,
    p_invoice_id: body.invoice_id ?? null,
    p_plan_code: body.plan_code ?? null,
    p_billing_cycle: body.billing_cycle ?? "monthly",
  });

  if (error) return Response.json({ error: error.message }, { status: 400, headers: CORS });

  if (!RAZORPAY_KEY_ID || !RAZORPAY_KEY_SECRET) {
    return Response.json({
      order,
      configured: false,
      message: "RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET not configured on Edge Function environment.",
    }, { headers: CORS });
  }

  const rzpRes = await fetch("https://api.razorpay.com/v1/orders", {
    method: "POST",
    headers: {
      Authorization: `Basic ${btoa(`${RAZORPAY_KEY_ID}:${RAZORPAY_KEY_SECRET}`)}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      amount: order.amount_paise,
      currency: order.currency,
      receipt: order.id,
      notes: { organization_id: body.organization_id, purpose: body.purpose },
    }),
  });

  const rzpJson = await rzpRes.json();
  if (!rzpRes.ok) {
    return Response.json({ error: rzpJson?.error?.description ?? "Razorpay order failed" }, { status: 502, headers: CORS });
  }

  const admin = createClient(SUPABASE_URL, SERVICE_KEY);
  await admin.from("payment_orders").update({ provider_order_id: rzpJson.id }).eq("id", order.id);

  return Response.json({
    configured: true,
    key_id: RAZORPAY_KEY_ID,
    order: { ...order, provider_order_id: rzpJson.id },
  }, { headers: CORS });
});
