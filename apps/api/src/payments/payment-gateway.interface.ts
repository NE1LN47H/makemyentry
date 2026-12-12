export const PAYMENT_GATEWAY = Symbol('PAYMENT_GATEWAY');

export interface CreateProviderOrderInput {
  amountInPaise: number;
  currency: string;
  receipt: string;
  notes?: Record<string, string>;
}

export interface CreateProviderOrderResult {
  providerOrderId: string;
  amountInPaise: number;
  currency: string;
  keyId: string;
}

export interface PaymentGateway {
  createOrder(
    input: CreateProviderOrderInput,
  ): Promise<CreateProviderOrderResult>;
  verifyWebhookSignature(rawBody: Buffer, signature: string): boolean;
}
