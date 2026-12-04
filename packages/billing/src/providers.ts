import { createHmac, timingSafeEqual } from "node:crypto";

export class PaymentProviderError extends Error {
  statusCode: number;
  code: string;

  constructor(message: string, statusCode = 502, code = "PAYMENT_PROVIDER_ERROR") {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

export function resolvePaystackSecretKey(): string | undefined {
  const candidates = [
    process.env.PAYSTACK_SECRET_KEY,
    process.env.PAYSTACK_TEST_SECRET_KEY,
    process.env.PAYSTACK_Test_SECRET_KEY,
  ];
  for (const candidate of candidates) {
    const trimmed = candidate?.trim();
    if (trimmed) return trimmed;
  }
  return undefined;
}

export function isStripeConfigured(): boolean {
  return Boolean(process.env.STRIPE_SECRET_KEY?.trim());
}

export function isPaystackConfigured(): boolean {
  return Boolean(resolvePaystackSecretKey());
}

export function getConfiguredPaymentProviders(): {
  stripe: boolean;
  paystack: boolean;
  anyConfigured: boolean;
} {
  const stripe = isStripeConfigured();
  const paystack = isPaystackConfigured();
  return { stripe, paystack, anyConfigured: stripe || paystack };
}

function encodeStripeForm(params: Record<string, string>): URLSearchParams {
  const body = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    body.append(k, v);
  }
  return body;
}

async function stripeRequest<T>(
  path: string,
  options: { method?: "GET" | "POST" | "DELETE"; form?: Record<string, string> } = {},
): Promise<T> {
  const key = process.env.STRIPE_SECRET_KEY?.trim();
  if (!key) {
    throw new PaymentProviderError(
      "Stripe secret key (STRIPE_SECRET_KEY) is not configured for live verified payments.",
      503,
      "PAYMENT_PROVIDER_NOT_CONFIGURED",
    );
  }

  const res = await fetch(`https://api.stripe.com/v1${path}`, {
    method: options.method ?? "GET",
    headers: {
      Authorization: `Bearer ${key}`,
      ...(options.form ? { "Content-Type": "application/x-www-form-urlencoded" } : {}),
    },
    body: options.form ? encodeStripeForm(options.form) : undefined,
  });

  const json = (await res.json().catch(() => ({}))) as {
    error?: { message?: string; code?: string };
  } & T;

  if (!res.ok) {
    throw new PaymentProviderError(
      json.error?.message ?? `Stripe API request failed (${res.status}).`,
      res.status >= 400 && res.status < 500 ? 400 : 502,
      json.error?.code ?? "STRIPE_API_ERROR",
    );
  }
  return json as T;
}

export interface StripeCheckoutSessionResponse {
  id: string;
  url: string | null;
  status: string | null;
  payment_status: string | null;
  mode: string;
  currency: string | null;
  amount_total: number | null;
  customer: string | null;
  subscription: string | StripeSubscriptionResponse | null;
  payment_intent: string | { id: string; latest_charge?: string | null } | null;
  client_reference_id: string | null;
  metadata?: Record<string, string>;
}

export interface StripeSubscriptionResponse {
  id: string;
  status: string;
  customer: string;
  current_period_start: number;
  current_period_end: number;
  cancel_at_period_end: boolean;
  canceled_at: number | null;
  trial_end: number | null;
  metadata?: Record<string, string>;
  items?: {
    data: Array<{
      id: string;
      price: {
        id: string;
        unit_amount: number | null;
        currency: string;
        recurring?: { interval?: string } | null;
      };
    }>;
  };
}

export async function createStripeSubscriptionCheckout(params: {
  userId: string;
  userEmail: string;
  planSlug: "plus" | "pro";
  planName: string;
  billingInterval: "month" | "year";
  unitAmountCents: number;
  currency?: string;
  stripePriceId?: string | null;
  successUrl: string;
  cancelUrl: string;
}): Promise<StripeCheckoutSessionResponse> {
  const currency = (params.currency || "USD").toLowerCase();
  const form: Record<string, string> = {
    mode: "subscription",
    success_url: params.successUrl,
    cancel_url: params.cancelUrl,
    customer_email: params.userEmail,
    client_reference_id: params.userId,
    "metadata[kind]": "subscription",
    "metadata[userId]": params.userId,
    "metadata[planSlug]": params.planSlug,
    "metadata[billingInterval]": params.billingInterval,
    "subscription_data[metadata][userId]": params.userId,
    "subscription_data[metadata][planSlug]": params.planSlug,
    "subscription_data[metadata][billingInterval]": params.billingInterval,
    "line_items[0][quantity]": "1",
  };

  if (params.stripePriceId) {
    form["line_items[0][price]"] = params.stripePriceId;
  } else {
    form["line_items[0][price_data][currency]"] = currency;
    form["line_items[0][price_data][unit_amount]"] = String(params.unitAmountCents);
    form["line_items[0][price_data][recurring][interval]"] = params.billingInterval;
    form["line_items[0][price_data][product_data][name]"] = params.planName;
  }

  return stripeRequest<StripeCheckoutSessionResponse>("/checkout/sessions", {
    method: "POST",
    form,
  });
}

export async function createStripeOneTimeCheckout(params: {
  userId: string;
  userEmail: string;
  reference: string;
  title: string;
  description: string;
  amountCents: number;
  currency?: string;
  metadata: Record<string, string>;
  successUrl: string;
  cancelUrl: string;
}): Promise<StripeCheckoutSessionResponse> {
  const currency = (params.currency || "USD").toLowerCase();
  const form: Record<string, string> = {
    mode: "payment",
    success_url: params.successUrl,
    cancel_url: params.cancelUrl,
    customer_email: params.userEmail,
    client_reference_id: params.reference,
    "line_items[0][quantity]": "1",
    "line_items[0][price_data][currency]": currency,
    "line_items[0][price_data][unit_amount]": String(params.amountCents),
    "line_items[0][price_data][product_data][name]": params.title,
    "line_items[0][price_data][product_data][description]": params.description,
    "payment_intent_data[metadata][reference]": params.reference,
  };

  for (const [k, v] of Object.entries(params.metadata)) {
    form[`metadata[${k}]`] = v;
    form[`payment_intent_data[metadata][${k}]`] = v;
  }

  return stripeRequest<StripeCheckoutSessionResponse>("/checkout/sessions", {
    method: "POST",
    form,
  });
}

export async function retrieveStripeCheckoutSession(
  sessionId: string,
): Promise<StripeCheckoutSessionResponse> {
  return stripeRequest<StripeCheckoutSessionResponse>(
    `/checkout/sessions/${encodeURIComponent(sessionId)}?expand[]=subscription&expand[]=payment_intent`,
  );
}

export async function retrieveStripeSubscription(
  subscriptionId: string,
): Promise<StripeSubscriptionResponse> {
  return stripeRequest<StripeSubscriptionResponse>(
    `/subscriptions/${encodeURIComponent(subscriptionId)}`,
  );
}

export async function updateStripeSubscriptionCancelAtPeriodEnd(
  subscriptionId: string,
  cancelAtPeriodEnd: boolean,
): Promise<StripeSubscriptionResponse> {
  return stripeRequest<StripeSubscriptionResponse>(
    `/subscriptions/${encodeURIComponent(subscriptionId)}`,
    {
      method: "POST",
      form: {
        cancel_at_period_end: cancelAtPeriodEnd ? "true" : "false",
      },
    },
  );
}

export async function updateStripeSubscriptionItemPlan(params: {
  subscriptionId: string;
  newPriceId?: string | null;
  planSlug: "plus" | "pro";
  billingInterval: "month" | "year";
}): Promise<StripeSubscriptionResponse> {
  const current = await retrieveStripeSubscription(params.subscriptionId);
  const itemId = current.items?.data[0]?.id;
  if (!itemId) {
    throw new PaymentProviderError("Active subscription item not found in Stripe.", 400);
  }
  if (!params.newPriceId) {
    throw new PaymentProviderError(
      "Target Stripe Price ID must be configured on this subscription plan before switching online.",
      400,
    );
  }
  return stripeRequest<StripeSubscriptionResponse>(
    `/subscriptions/${encodeURIComponent(params.subscriptionId)}`,
    {
      method: "POST",
      form: {
        "items[0][id]": itemId,
        "items[0][price]": params.newPriceId,
        proration_behavior: "create_prorations",
        cancel_at_period_end: "false",
        "metadata[planSlug]": params.planSlug,
        "metadata[billingInterval]": params.billingInterval,
      },
    },
  );
}

export async function createStripeRefund(params: {
  paymentIntentId: string;
  amountCents?: number;
  reason?: string;
}): Promise<{ id: string; status: string; amount: number }> {
  const form: Record<string, string> = {
    payment_intent: params.paymentIntentId,
  };
  if (params.amountCents && params.amountCents > 0) {
    form.amount = String(params.amountCents);
  }
  if (params.reason) {
    form["metadata[adminReason]"] = params.reason.slice(0, 200);
  }
  return stripeRequest<{ id: string; status: string; amount: number }>("/refunds", {
    method: "POST",
    form,
  });
}

export async function createStripeTransfer(params: {
  destinationAccountId: string;
  amountCents: number;
  currency: string;
  transferGroup: string;
}): Promise<{ id: string; amount: number; currency: string }> {
  return stripeRequest<{ id: string; amount: number; currency: string }>("/transfers", {
    method: "POST",
    form: {
      destination: params.destinationAccountId,
      amount: String(params.amountCents),
      currency: params.currency.toLowerCase(),
      transfer_group: params.transferGroup,
    },
  });
}

export function verifyStripeWebhookSignature(
  rawBody: string,
  signatureHeader: string | null,
  webhookSecret = process.env.STRIPE_WEBHOOK_SECRET?.trim(),
): boolean {
  if (!signatureHeader || !webhookSecret) return false;
  const parts = signatureHeader.split(",").map((s) => s.trim());
  const tPart = parts.find((p) => p.startsWith("t="));
  const v1Parts = parts.filter((p) => p.startsWith("v1=")).map((p) => p.slice(3));
  if (!tPart || v1Parts.length === 0) return false;

  const timestamp = Number.parseInt(tPart.slice(2), 10);
  if (!Number.isFinite(timestamp)) return false;
  const nowSeconds = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSeconds - timestamp) > 300) {
    return false;
  }

  const signedPayload = `${timestamp}.${rawBody}`;
  const expectedSig = createHmac("sha256", webhookSecret).update(signedPayload).digest("hex");
  const expectedBuf = Buffer.from(expectedSig, "utf8");

  return v1Parts.some((sig) => {
    const sigBuf = Buffer.from(sig, "utf8");
    return sigBuf.length === expectedBuf.length && timingSafeEqual(sigBuf, expectedBuf);
  });
}

async function paystackRequest<T>(
  path: string,
  options: { method?: "GET" | "POST"; body?: Record<string, unknown> } = {},
): Promise<T> {
  const key = resolvePaystackSecretKey();
  if (!key) {
    throw new PaymentProviderError(
      "Paystack secret key (PAYSTACK_SECRET_KEY) is not configured for live verified payments.",
      503,
      "PAYMENT_PROVIDER_NOT_CONFIGURED",
    );
  }

  const res = await fetch(`https://api.paystack.co${path}`, {
    method: options.method ?? "GET",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });

  const json = (await res.json().catch(() => ({}))) as {
    status?: boolean;
    message?: string;
    data?: T;
  };
  if (!res.ok || !json.status || !json.data) {
    throw new PaymentProviderError(
      json.message ?? `Paystack API request failed (${res.status}).`,
      res.status >= 400 && res.status < 500 ? 400 : 502,
      "PAYSTACK_API_ERROR",
    );
  }
  return json.data;
}

export interface PaystackInitializeResponse {
  authorization_url: string;
  access_code: string;
  reference: string;
}

export interface PaystackVerifyResponse {
  id: number;
  status: string;
  reference: string;
  amount: number;
  currency: string;
  paid_at: string | null;
  customer?: { email?: string; customer_code?: string };
  metadata?: Record<string, unknown>;
}

export async function initializePaystackCheckout(params: {
  email: string;
  amountMinorUnits: number;
  currency: string;
  reference: string;
  callbackUrl: string;
  planCode?: string | null;
  metadata: Record<string, unknown>;
}): Promise<PaystackInitializeResponse> {
  return paystackRequest<PaystackInitializeResponse>("/transaction/initialize", {
    method: "POST",
    body: {
      email: params.email,
      amount: params.amountMinorUnits,
      currency: params.currency.toUpperCase(),
      reference: params.reference,
      callback_url: params.callbackUrl,
      ...(params.planCode ? { plan: params.planCode } : {}),
      metadata: params.metadata,
    },
  });
}

export async function verifyPaystackTransaction(
  reference: string,
): Promise<PaystackVerifyResponse> {
  return paystackRequest<PaystackVerifyResponse>(
    `/transaction/verify/${encodeURIComponent(reference)}`,
  );
}

export async function createPaystackRefund(params: {
  reference: string;
  amountMinorUnits?: number;
  reason?: string;
}): Promise<{ id: number; status: string }> {
  return paystackRequest<{ id: number; status: string }>("/refund", {
    method: "POST",
    body: {
      transaction: params.reference,
      ...(params.amountMinorUnits ? { amount: params.amountMinorUnits } : {}),
      ...(params.reason ? { merchant_note: params.reason } : {}),
    },
  });
}

export async function createPaystackTransferRecipient(params: {
  name: string;
  accountNumber: string;
  bankCode: string;
  currency: string;
}): Promise<{ recipient_code: string }> {
  return paystackRequest<{ recipient_code: string }>("/transferrecipient", {
    method: "POST",
    body: {
      type: "nuban",
      name: params.name,
      account_number: params.accountNumber,
      bank_code: params.bankCode,
      currency: params.currency.toUpperCase(),
    },
  });
}

export async function initiatePaystackTransfer(params: {
  recipientCode: string;
  amountMinorUnits: number;
  currency: string;
  reference: string;
  reason: string;
}): Promise<{ transfer_code: string; status: string; reference: string }> {
  return paystackRequest<{ transfer_code: string; status: string; reference: string }>(
    "/transfer",
    {
      method: "POST",
      body: {
        source: "balance",
        amount: params.amountMinorUnits,
        recipient: params.recipientCode,
        currency: params.currency.toUpperCase(),
        reference: params.reference,
        reason: params.reason,
      },
    },
  );
}

export function verifyPaystackWebhookSignature(
  rawBody: string,
  signatureHeader: string | null,
  secretKey = resolvePaystackSecretKey(),
): boolean {
  if (!signatureHeader || !secretKey) return false;
  const expected = createHmac("sha512", secretKey).update(rawBody).digest("hex");
  const expectedBuf = Buffer.from(expected, "utf8");
  const providedBuf = Buffer.from(signatureHeader.trim(), "utf8");
  return providedBuf.length === expectedBuf.length && timingSafeEqual(providedBuf, expectedBuf);
}
