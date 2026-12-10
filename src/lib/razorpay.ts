import { supabase } from "@/integrations/supabase/client";

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => { open: () => void };
  }
}

export interface CheckoutResponse {
  configured: boolean;
  key_id?: string;
  message?: string;
  order: {
    id: string;
    provider_order_id: string;
    amount: number;
    amount_paise: number;
    currency: string;
    purpose: "invoice" | "subscription";
  };
}

/** Creates a verified payment_orders row via Edge Function (or direct RPC fallback) and launches Razorpay Checkout if configured. */
export async function initiateRazorpayCheckout(params: {
  organization_id: string;
  purpose: "invoice" | "subscription";
  invoice_id?: string;
  plan_code?: string;
  billing_cycle?: "monthly" | "yearly";
  prefill?: { name?: string | null; email?: string | null };
  description: string;
}): Promise<{ opened: boolean; orderId: string; message: string }> {
  let result: CheckoutResponse | null = null;

  const fn = await supabase.functions.invoke("razorpay-checkout", { body: params });
  if (!fn.error && fn.data && !(fn.data as { error?: string }).error) {
    result = fn.data as CheckoutResponse;
  } else {
    // Fallback to DB order creation when Edge Function isn't deployed locally
    const rpcRes = await supabase.rpc("create_razorpay_order", {
      p_org: params.organization_id,
      p_purpose: params.purpose,
      p_invoice_id: params.invoice_id,
      p_plan_code: params.plan_code,
      p_billing_cycle: params.billing_cycle ?? "monthly",
    });
    if (rpcRes.error) throw rpcRes.error;
    result = {
      configured: false,
      order: rpcRes.data as unknown as CheckoutResponse["order"],
      message: "Order created. Deploy razorpay-checkout & razorpay-webhook Edge Functions with Razorpay keys to open live checkout.",
    };
  }

  if (result.configured && result.key_id && window.Razorpay) {
    const rzp = new window.Razorpay({
      key: result.key_id,
      amount: result.order.amount_paise,
      currency: result.order.currency,
      name: "HostelHub",
      description: params.description,
      order_id: result.order.provider_order_id,
      prefill: {
        name: params.prefill?.name ?? undefined,
        email: params.prefill?.email ?? undefined,
      },
    });
    rzp.open();
    return { opened: true, orderId: result.order.provider_order_id, message: "Razorpay checkout opened" };
  }

  return {
    opened: false,
    orderId: result.order.provider_order_id,
    message: result.message ?? `Order ${result.order.provider_order_id} created`,
  };
}
