import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import type {
  CreateProviderOrderInput,
  CreateProviderOrderResult,
  PaymentGateway,
} from './payment-gateway.interface.js';

interface RazorpayOrderResponse {
  id: string;
  amount: number;
  currency: string;
}

/**
 * Razorpay payment gateway adapter using native fetch and HMAC-SHA256
 * webhook verification. Falls back to a deterministic local stub order in
 * non-production environments when Razorpay credentials are not configured.
 */
@Injectable()
export class RazorpayGatewayService implements PaymentGateway {
  private readonly logger = new Logger(RazorpayGatewayService.name);

  constructor(private readonly config: ConfigService) {}

  async createOrder(
    input: CreateProviderOrderInput,
  ): Promise<CreateProviderOrderResult> {
    const keyId = this.config.get<string>('RAZORPAY_KEY_ID');
    const keySecret = this.config.get<string>('RAZORPAY_KEY_SECRET');
    const nodeEnv = this.config.get<string>('NODE_ENV') ?? 'development';

    if (!keyId || !keySecret) {
      if (nodeEnv === 'production') {
        throw new ServiceUnavailableException(
          'Payment gateway credentials are not configured',
        );
      }

      this.logger.warn(
        'RAZORPAY_KEY_ID/SECRET not set; issuing local stub order for non-production',
      );
      return {
        providerOrderId: `order_stub_${randomUUID().replaceAll('-', '').slice(0, 14)}`,
        amountInPaise: input.amountInPaise,
        currency: input.currency,
        keyId: 'rzp_test_stub',
      };
    }

    const authHeader = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
    const response = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${authHeader}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        amount: input.amountInPaise,
        currency: input.currency,
        receipt: input.receipt,
        notes: input.notes ?? {},
      }),
    });

    if (!response.ok) {
      this.logger.error(`Razorpay order creation failed with ${response.status}`);
      throw new ServiceUnavailableException(
        'Unable to create payment order with gateway',
      );
    }

    const data = (await response.json()) as RazorpayOrderResponse;
    return {
      providerOrderId: data.id,
      amountInPaise: data.amount,
      currency: data.currency,
      keyId,
    };
  }

  verifyWebhookSignature(rawBody: Buffer, signature: string): boolean {
    const webhookSecret = this.config.get<string>('RAZORPAY_WEBHOOK_SECRET');
    if (!webhookSecret || !signature || rawBody.length === 0) {
      return false;
    }

    const expected = createHmac('sha256', webhookSecret)
      .update(rawBody)
      .digest('hex');

    const expectedBuf = Buffer.from(expected, 'utf8');
    const actualBuf = Buffer.from(signature, 'utf8');
    if (expectedBuf.length !== actualBuf.length) {
      return false;
    }

    return timingSafeEqual(expectedBuf, actualBuf);
  }
}
