import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  bookingItems,
  bookings,
  payments,
  webhookEvents,
} from '@makemyentry/database';
import { and, asc, desc, eq, sql } from 'drizzle-orm';
import { createHash, randomUUID } from 'node:crypto';
import { BookingExpiryService } from '../bookings/booking-expiry.service.js';
import { DatabaseService } from '../database/database.service.js';
import { InventoryService } from '../ticket-types/inventory.service.js';
import { TicketsService } from '../tickets/tickets.service.js';
import { WaitlistNotificationService } from '../waitlist/waitlist-notification.service.js';
import {
  type AllocatedWaitlistOffer,
  type ExpiredOfferMeta,
  WaitlistService,
} from '../waitlist/waitlist.service.js';
import type { CreatePaymentOrderDto } from './dto/create-payment-order.dto.js';
import {
  PAYMENT_GATEWAY,
  type PaymentGateway,
} from './payment-gateway.interface.js';

interface RazorpayWebhookPayload {
  id?: string;
  event?: string;
  payload?: {
    payment?: {
      entity?: {
        id?: string;
        order_id?: string;
        amount?: number;
        currency?: string;
        error_description?: string;
      };
    };
  };
}

@Injectable()
export class PaymentsService {
  constructor(
    private readonly database: DatabaseService,
    @Inject(PAYMENT_GATEWAY) private readonly paymentGateway: PaymentGateway,
    private readonly config: ConfigService,
    private readonly bookingExpiryService: BookingExpiryService,
    private readonly inventoryService: InventoryService,
    private readonly ticketsService: TicketsService,
    private readonly waitlistService: WaitlistService,
    private readonly waitlistNotificationService: WaitlistNotificationService,
  ) {}

  async createOrderForUser(userId: string, dto: CreatePaymentOrderDto) {
    const [booking] = await this.database.db
      .select()
      .from(bookings)
      .where(and(eq(bookings.id, dto.bookingId), eq(bookings.userId, userId)))
      .limit(1);

    if (!booking) {
      throw new NotFoundException('Booking not found');
    }

    if (booking.status === 'confirmed') {
      throw new ConflictException('Booking is already confirmed');
    }

    if (booking.status !== 'pending') {
      throw new ConflictException(`Booking is ${booking.status}`);
    }

    const now = new Date();
    if (booking.expiresAt && booking.expiresAt <= now) {
      await this.bookingExpiryService.releaseExpiredBooking(booking.id, now);
      throw new ConflictException('Booking reservation has expired');
    }

    if (booking.totalInPaise <= 0) {
      throw new BadRequestException('Free bookings do not require payment');
    }

    const [existingPayment] = await this.database.db
      .select()
      .from(payments)
      .where(
        and(
          eq(payments.bookingId, booking.id),
          eq(payments.provider, 'razorpay'),
          eq(payments.status, 'pending'),
        ),
      )
      .orderBy(desc(payments.createdAt))
      .limit(1);

    if (
      existingPayment &&
      existingPayment.providerOrderId &&
      existingPayment.amountInPaise === booking.totalInPaise
    ) {
      return {
        paymentId: existingPayment.id,
        bookingId: booking.id,
        provider: existingPayment.provider,
        providerOrderId: existingPayment.providerOrderId,
        amountInPaise: existingPayment.amountInPaise,
        currency: existingPayment.currency,
        keyId:
          this.config.get<string>('RAZORPAY_KEY_ID') ?? 'rzp_test_stub',
      };
    }

    const order = await this.paymentGateway.createOrder({
      amountInPaise: booking.totalInPaise,
      currency: booking.currency,
      receipt: booking.bookingReference,
      notes: {
        bookingId: booking.id,
        bookingReference: booking.bookingReference,
      },
    });

    const [createdPayment] = await this.database.db
      .insert(payments)
      .values({
        bookingId: booking.id,
        provider: 'razorpay',
        providerOrderId: order.providerOrderId,
        status: 'pending',
        amountInPaise: order.amountInPaise,
        currency: order.currency,
      })
      .returning();

    if (!createdPayment) {
      throw new ConflictException('Unable to record payment order');
    }

    return {
      paymentId: createdPayment.id,
      bookingId: booking.id,
      provider: createdPayment.provider,
      providerOrderId: createdPayment.providerOrderId,
      amountInPaise: createdPayment.amountInPaise,
      currency: createdPayment.currency,
      keyId: order.keyId,
    };
  }

  async confirmMockOrderForUser(userId: string, dto: CreatePaymentOrderDto) {
    const nodeEnv = this.config.get<string>('NODE_ENV') ?? 'development';
    const allowMock = this.config.get<string>('ALLOW_MOCK_PAYMENTS') === 'true';
    if (nodeEnv === 'production' && !allowMock) {
      throw new ForbiddenException(
        'Mock payment confirmation is disabled in production',
      );
    }

    let confirmedBookingId: string | null = null;
    let expiredOfferMeta: ExpiredOfferMeta | null = null;
    let allocatedOffers: AllocatedWaitlistOffer[] = [];
    const result = await this.database.db.transaction(async (tx) => {
      const lockedBookingRows = await tx.execute<{
        id: string;
        user_id: string;
        status: string;
        expires_at: Date | string | null;
      }>(
        sql`SELECT id, user_id, status, expires_at FROM bookings WHERE id = ${dto.bookingId} FOR UPDATE`,
      );
      const booking = lockedBookingRows[0];

      if (!booking || booking.user_id !== userId) {
        throw new NotFoundException('Booking not found');
      }

      if (booking.status === 'confirmed') {
        return { bookingId: booking.id, status: 'confirmed' as const };
      }

      if (booking.status !== 'pending') {
        throw new ConflictException(`Booking is ${booking.status}`);
      }

      if (booking.expires_at && new Date(booking.expires_at) <= new Date()) {
        const now = new Date();
        const expiredItems = await tx
          .select({
            ticketTypeId: bookingItems.ticketTypeId,
            quantity: bookingItems.quantity,
          })
          .from(bookingItems)
          .where(eq(bookingItems.bookingId, booking.id))
          .orderBy(asc(bookingItems.ticketTypeId));

        await tx
          .update(bookings)
          .set({ status: 'expired' })
          .where(eq(bookings.id, booking.id));
        expiredOfferMeta =
          await this.waitlistService.markStatusForOfferedBooking(
            tx,
            booking.id,
            'expired',
            now,
          );
        const offers: AllocatedWaitlistOffer[] = [];
        for (const item of expiredItems) {
          const allocation = await this.waitlistService.allocateFromRelease(
            tx,
            item.ticketTypeId,
            item.quantity,
            { now, source: 'reserved' },
          );
          offers.push(...allocation.allocatedOffers);
        }
        allocatedOffers = offers;
        return { expired: true as const };
      }

      const [pendingPayment] = await tx
        .select()
        .from(payments)
        .where(
          and(
            eq(payments.bookingId, booking.id),
            eq(payments.provider, 'razorpay'),
            eq(payments.status, 'pending'),
          ),
        )
        .orderBy(desc(payments.createdAt))
        .limit(1);

      if (
        !pendingPayment?.providerOrderId ||
        !pendingPayment.providerOrderId.startsWith('order_stub_')
      ) {
        throw new BadRequestException(
          'Mock confirmation is only available for stub test orders',
        );
      }

      const items = await tx
        .select({
          ticketTypeId: bookingItems.ticketTypeId,
          quantity: bookingItems.quantity,
        })
        .from(bookingItems)
        .where(eq(bookingItems.bookingId, booking.id));

      await this.inventoryService.convertReservedToSold(tx, items);

      await tx
        .update(bookings)
        .set({ status: 'confirmed', expiresAt: null })
        .where(eq(bookings.id, booking.id));

      await tx
        .update(payments)
        .set({
          status: 'succeeded',
          providerPaymentId: `pay_stub_${randomUUID().slice(0, 12)}`,
        })
        .where(eq(payments.id, pendingPayment.id));

      await this.waitlistService.markClaimedForBooking(tx, booking.id);
      await this.ticketsService.issueTicketsForBooking(tx, booking.id);
      confirmedBookingId = booking.id;

      return { bookingId: booking.id, status: 'confirmed' as const };
    });

    if ('expired' in result && result.expired) {
      if (expiredOfferMeta) {
        await this.waitlistNotificationService.dispatchExpiryNotifications([
          expiredOfferMeta,
        ]);
      }
      if (allocatedOffers.length > 0) {
        await this.waitlistNotificationService.dispatchOfferNotifications(
          allocatedOffers,
        );
      }
      throw new ConflictException('Booking reservation has expired');
    }

    if (confirmedBookingId) {
      await this.ticketsService.sendBookingConfirmationEmail(
        confirmedBookingId,
      );
    }

    return result;
  }

  async handleRazorpayWebhook(
    rawBody: Buffer,
    signature: string | undefined,
    eventIdHeader: string | undefined,
  ) {
    if (
      !signature ||
      !this.paymentGateway.verifyWebhookSignature(rawBody, signature)
    ) {
      throw new UnauthorizedException('Invalid webhook signature');
    }

    let payload: RazorpayWebhookPayload;
    try {
      payload = JSON.parse(rawBody.toString('utf8')) as RazorpayWebhookPayload;
    } catch {
      throw new BadRequestException('Invalid webhook JSON payload');
    }

    const payloadHash = createHash('sha256').update(rawBody).digest('hex');
    const providerEventId =
      eventIdHeader?.trim() || payload.id?.trim() || payloadHash;
    const eventType = payload.event ?? 'unknown';

    let confirmedBookingId: string | null = null;
    let webhookExpiredOffer: ExpiredOfferMeta | null = null;
    let webhookAllocatedOffers: AllocatedWaitlistOffer[] = [];

    const outcome = await this.database.db.transaction(async (tx) => {
      const [insertedEvent] = await tx
        .insert(webhookEvents)
        .values({
          provider: 'razorpay',
          providerEventId,
          eventType,
          payloadHash,
          status: 'received',
        })
        .onConflictDoNothing()
        .returning({ id: webhookEvents.id });

      if (!insertedEvent) {
        return { received: true, duplicate: true };
      }

      const markWebhook = async (
        status: 'processed' | 'ignored' | 'failed',
        errorMessage?: string,
      ) => {
        await tx
          .update(webhookEvents)
          .set({
            status,
            errorMessage: errorMessage ?? null,
            processedAt: new Date(),
          })
          .where(eq(webhookEvents.id, insertedEvent.id));
      };

      const entity = payload.payload?.payment?.entity;
      const providerOrderId = entity?.order_id;
      const providerPaymentId = entity?.id;

      if (eventType === 'payment.captured' || eventType === 'order.paid') {
        if (!providerOrderId) {
          await markWebhook('ignored', 'Missing order_id in webhook payload');
          return { received: true, status: 'ignored' };
        }

        const [payment] = await tx
          .select()
          .from(payments)
          .where(
            and(
              eq(payments.provider, 'razorpay'),
              eq(payments.providerOrderId, providerOrderId),
            ),
          )
          .limit(1);

        if (!payment) {
          await markWebhook('ignored', 'Payment order not found');
          return { received: true, status: 'ignored' };
        }

        const amountMatches = entity?.amount === payment.amountInPaise;
        const currencyMatches =
          typeof entity?.currency === 'string' &&
          entity.currency.toUpperCase() === payment.currency.toUpperCase();

        if (!amountMatches || !currencyMatches) {
          await tx
            .update(payments)
            .set({
              status: 'failed',
              providerPaymentId: providerPaymentId ?? payment.providerPaymentId,
              failureReason: 'Amount or currency mismatch',
            })
            .where(eq(payments.id, payment.id));

          await markWebhook('failed', 'Amount or currency mismatch');
          return { received: true, status: 'failed' };
        }

        const lockedBookingRows = await tx.execute<{
          id: string;
          status: string;
          expires_at: Date | string | null;
        }>(
          sql`SELECT id, status, expires_at FROM bookings WHERE id = ${payment.bookingId} FOR UPDATE`,
        );
        const lockedBooking = lockedBookingRows[0];

        if (!lockedBooking) {
          await markWebhook('failed', 'Associated booking missing');
          return { received: true, status: 'failed' };
        }

        if (
          lockedBooking.status === 'pending' &&
          lockedBooking.expires_at &&
          new Date(lockedBooking.expires_at) <= new Date()
        ) {
          const now = new Date();
          const expiredItems = await tx
            .select({
              ticketTypeId: bookingItems.ticketTypeId,
              quantity: bookingItems.quantity,
            })
            .from(bookingItems)
            .where(eq(bookingItems.bookingId, lockedBooking.id))
            .orderBy(asc(bookingItems.ticketTypeId));

          await tx
            .update(bookings)
            .set({ status: 'expired' })
            .where(eq(bookings.id, lockedBooking.id));

          webhookExpiredOffer =
            await this.waitlistService.markStatusForOfferedBooking(
              tx,
              lockedBooking.id,
              'expired',
              now,
            );
          const offers: AllocatedWaitlistOffer[] = [];
          for (const item of expiredItems) {
            const allocation = await this.waitlistService.allocateFromRelease(
              tx,
              item.ticketTypeId,
              item.quantity,
              { now, source: 'reserved' },
            );
            offers.push(...allocation.allocatedOffers);
          }
          webhookAllocatedOffers = offers;

          await tx
            .update(payments)
            .set({
              status: 'failed',
              providerPaymentId: providerPaymentId ?? payment.providerPaymentId,
              failureReason: 'Booking reservation has expired',
            })
            .where(eq(payments.id, payment.id));

          await markWebhook('ignored', 'Booking reservation has expired');
          return { received: true, status: 'ignored' };
        }

        if (lockedBooking.status === 'confirmed') {
          await tx
            .update(payments)
            .set({
              status: 'succeeded',
              providerPaymentId: providerPaymentId ?? payment.providerPaymentId,
            })
            .where(eq(payments.id, payment.id));
          await markWebhook('processed');
          return { received: true, status: 'processed' };
        }

        if (lockedBooking.status !== 'pending') {
          await tx
            .update(payments)
            .set({
              status: 'failed',
              providerPaymentId: providerPaymentId ?? payment.providerPaymentId,
              failureReason: `Booking is already ${lockedBooking.status}`,
            })
            .where(eq(payments.id, payment.id));
          await markWebhook(
            'ignored',
            `Booking is already ${lockedBooking.status}`,
          );
          return { received: true, status: 'ignored' };
        }

        const items = await tx
          .select({
            ticketTypeId: bookingItems.ticketTypeId,
            quantity: bookingItems.quantity,
          })
          .from(bookingItems)
          .where(eq(bookingItems.bookingId, lockedBooking.id));

        await this.inventoryService.convertReservedToSold(tx, items);

        await tx
          .update(bookings)
          .set({
            status: 'confirmed',
            expiresAt: null,
          })
          .where(eq(bookings.id, lockedBooking.id));

        await tx
          .update(payments)
          .set({
            status: 'succeeded',
            providerPaymentId: providerPaymentId ?? payment.providerPaymentId,
          })
          .where(eq(payments.id, payment.id));

        await this.waitlistService.markClaimedForBooking(tx, lockedBooking.id);
        await this.ticketsService.issueTicketsForBooking(tx, lockedBooking.id);
        confirmedBookingId = lockedBooking.id;

        await markWebhook('processed');
        return { received: true, status: 'processed' };
      }

      if (eventType === 'payment.failed') {
        if (providerOrderId) {
          await tx
            .update(payments)
            .set({
              status: 'failed',
              providerPaymentId: providerPaymentId ?? null,
              failureReason:
                entity?.error_description ?? 'Payment failed at gateway',
            })
            .where(
              and(
                eq(payments.provider, 'razorpay'),
                eq(payments.providerOrderId, providerOrderId),
                eq(payments.status, 'pending'),
              ),
            );
        }
        await markWebhook('processed');
        return { received: true, status: 'processed' };
      }

      await markWebhook('ignored', `Unhandled event type: ${eventType}`);
      return { received: true, status: 'ignored' };
    });

    if (webhookExpiredOffer) {
      await this.waitlistNotificationService.dispatchExpiryNotifications([
        webhookExpiredOffer,
      ]);
    }
    if (webhookAllocatedOffers.length > 0) {
      await this.waitlistNotificationService.dispatchOfferNotifications(
        webhookAllocatedOffers,
      );
    }

    if (confirmedBookingId) {
      await this.ticketsService.sendBookingConfirmationEmail(
        confirmedBookingId,
      );
    }

    return outcome;
  }
}
