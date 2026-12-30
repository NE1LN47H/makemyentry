import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { pushTokens, users } from '@makemyentry/database';
import { eq } from 'drizzle-orm';
import { DatabaseService } from '../database/database.service.js';
import {
  EMAIL_SENDER,
  type EmailSender,
} from '../notifications/email-sender.interface.js';
import {
  PUSH_SENDER,
  type PushSender,
} from '../notifications/push-sender.interface.js';
import type { AllocatedWaitlistOffer } from './waitlist.service.js';

export interface ExpiredOfferNotificationPayload {
  waitlistEntryId: string;
  userId: string;
  eventId: string;
  eventTitle: string;
  eventTimezone: string;
  ticketTypeId: string;
  ticketTypeName: string;
  quantity: number;
  bookingId: string | null;
  expiredAt: Date;
}

const MAX_RETRIES = 3;
const RETRY_DELAYS_MS = [150, 500];
const MAX_DEDUP_KEYS = 10_000;

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function formatLocalDateTime(date: Date, timezone: string): string {
  try {
    return new Intl.DateTimeFormat('en-IN', {
      dateStyle: 'medium',
      timeStyle: 'medium',
      timeZone: timezone || 'Asia/Kolkata',
    }).format(date);
  } catch {
    return date.toUTCString();
  }
}

@Injectable()
export class WaitlistNotificationService {
  private readonly logger = new Logger(WaitlistNotificationService.name);
  private readonly dispatchedKeys = new Set<string>();

  constructor(
    private readonly databaseService: DatabaseService,
    private readonly configService: ConfigService,
    @Inject(EMAIL_SENDER) private readonly emailSender: EmailSender,
    @Inject(PUSH_SENDER) private readonly pushSender: PushSender,
  ) {}

  private getWebAppUrl(): string {
    const raw =
      this.configService.get<string>('WEB_APP_URL') ?? 'http://localhost:3000';
    return raw.replace(/\/+$/, '');
  }

  private rememberDispatchKey(key: string): boolean {
    if (this.dispatchedKeys.has(key)) {
      return false;
    }
    if (this.dispatchedKeys.size >= MAX_DEDUP_KEYS) {
      const oldest = this.dispatchedKeys.values().next().value;
      if (oldest !== undefined) {
        this.dispatchedKeys.delete(oldest);
      }
    }
    this.dispatchedKeys.add(key);
    return true;
  }

  private async sleep(ms: number): Promise<void> {
    if (ms <= 0 || process.env.NODE_ENV === 'test') {
      return;
    }
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, ms);
      timer.unref?.();
    });
  }

  private async withRetry(
    label: string,
    operation: () => Promise<void>,
  ): Promise<boolean> {
    for (let attempt = 1; attempt <= MAX_RETRIES; attempt += 1) {
      try {
        await operation();
        return true;
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'unknown error';
        if (attempt < MAX_RETRIES) {
          this.logger.warn(
            `${label} failed (attempt ${attempt}/${MAX_RETRIES}): ${message}. Retrying.`,
          );
          const delay =
            RETRY_DELAYS_MS[attempt - 1] ??
            RETRY_DELAYS_MS[RETRY_DELAYS_MS.length - 1] ??
            0;
          await this.sleep(delay);
        } else {
          this.logger.error(
            `${label} permanently failed after ${MAX_RETRIES} attempts: ${message}`,
          );
        }
      }
    }
    return false;
  }

  /**
   * Dispatches Email + Expo Push notifications for newly offered waitlist
   * entries. Must be called AFTER the allocation transaction commits; never
   * throws so notification failures cannot affect bookings or inventory.
   */
  async dispatchOfferNotifications(
    offers: AllocatedWaitlistOffer[],
  ): Promise<void> {
    for (const offer of offers) {
      await this.dispatchSingleOfferNotification(offer);
    }
  }

  async dispatchSingleOfferNotification(
    offer: AllocatedWaitlistOffer,
  ): Promise<void> {
    const emailKey = `offer:email:${offer.waitlistEntryId}`;
    const pushKey = `offer:push:${offer.waitlistEntryId}`;
    const checkoutPath = `/checkout/${offer.bookingId}`;
    const checkoutUrl = `${this.getWebAppUrl()}${checkoutPath}`;
    const expiresUtc = offer.offerExpiresAt.toISOString();
    const expiresLocal = formatLocalDateTime(
      offer.offerExpiresAt,
      offer.eventTimezone,
    );

    if (this.rememberDispatchKey(emailKey)) {
      const user = await this.loadUserRecipient(offer.userId);
      if (user) {
        const safeName = escapeHtml(user.name);
        const safeEvent = escapeHtml(offer.eventTitle);
        const safeTier = escapeHtml(offer.ticketTypeName);
        const safeUrl = escapeHtml(checkoutUrl);
        const qtyLabel = `${offer.quantity} ticket${offer.quantity === 1 ? '' : 's'}`;

        await this.withRetry(
          `waitlist offer email (${offer.waitlistEntryId})`,
          () =>
            this.emailSender.send({
              to: user.email,
              subject: `Ticket Available: ${offer.eventTitle} — Claim within 10 minutes`,
              html: [
                `<p>Hi ${safeName},</p>`,
                `<p>Great news! <strong>${qtyLabel}</strong> for <strong>${safeEvent}</strong> (<strong>${safeTier}</strong>) ${offer.quantity === 1 ? 'is' : 'are'} now reserved for you.</p>`,
                `<p><strong>Offer expires:</strong> ${escapeHtml(expiresLocal)} (${escapeHtml(offer.eventTimezone)}) / <code>${escapeHtml(expiresUtc)}</code></p>`,
                `<p><strong>Booking ID:</strong> <code>${escapeHtml(offer.bookingId)}</code> (${escapeHtml(offer.bookingReference)})</p>`,
                `<p><a href="${safeUrl}">Claim &amp; Pay Now</a></p>`,
                `<p>If unpaid before the deadline, your hold will automatically expire and pass to the next person on the waitlist.</p>`,
              ].join(''),
              text: [
                `Hi ${user.name},`,
                `${qtyLabel} for ${offer.eventTitle} (${offer.ticketTypeName}) ${offer.quantity === 1 ? 'is' : 'are'} now reserved for you.`,
                `Booking ID: ${offer.bookingId} (${offer.bookingReference})`,
                `Offer expires: ${expiresLocal} (${offer.eventTimezone}) / ${expiresUtc}`,
                `Claim & Pay: ${checkoutUrl}`,
              ].join('\n'),
            }),
        );
      }
    }

    if (this.rememberDispatchKey(pushKey)) {
      await this.dispatchPushToUser(
        `waitlist offer push (${offer.waitlistEntryId})`,
        offer.userId,
        {
          title: `Ticket available: ${offer.eventTitle}`,
          body: `${offer.quantity} × ${offer.ticketTypeName} held for 10 min. Claim before ${expiresLocal}.`,
          data: {
            type: 'waitlist_offered',
            waitlistEntryId: offer.waitlistEntryId,
            eventId: offer.eventId,
            ticketTypeId: offer.ticketTypeId,
            bookingId: offer.bookingId,
            checkoutPath,
            offerExpiresAt: expiresUtc,
          },
        },
      );
    }
  }

  /**
   * Dispatches Email + Expo Push notifications for expired waitlist offers.
   * Must be called AFTER the expiry transaction commits; never throws.
   */
  async dispatchExpiryNotifications(
    expiredOffers: ExpiredOfferNotificationPayload[],
  ): Promise<void> {
    for (const expired of expiredOffers) {
      await this.dispatchSingleExpiryNotification(expired);
    }
  }

  async dispatchSingleExpiryNotification(
    expired: ExpiredOfferNotificationPayload,
  ): Promise<void> {
    const emailKey = `expired:email:${expired.waitlistEntryId}`;
    const pushKey = `expired:push:${expired.waitlistEntryId}`;
    const eventUrl = `${this.getWebAppUrl()}/events/${expired.eventId}`;
    const expiredUtc = expired.expiredAt.toISOString();
    const expiredLocal = formatLocalDateTime(
      expired.expiredAt,
      expired.eventTimezone,
    );

    if (this.rememberDispatchKey(emailKey)) {
      const user = await this.loadUserRecipient(expired.userId);
      if (user) {
        const safeName = escapeHtml(user.name);
        const safeEvent = escapeHtml(expired.eventTitle);
        const safeTier = escapeHtml(expired.ticketTypeName);
        const safeUrl = escapeHtml(eventUrl);
        const qtyLabel = `${expired.quantity} ticket${expired.quantity === 1 ? '' : 's'}`;

        await this.withRetry(
          `waitlist expiry email (${expired.waitlistEntryId})`,
          () =>
            this.emailSender.send({
              to: user.email,
              subject: `Waitlist Offer Expired: ${expired.eventTitle}`,
              html: [
                `<p>Hi ${safeName},</p>`,
                `<p>Your 10-minute waitlist offer for <strong>${qtyLabel}</strong> of <strong>${safeEvent}</strong> (<strong>${safeTier}</strong>) expired at ${escapeHtml(expiredLocal)} (${escapeHtml(expired.eventTimezone)}) / <code>${escapeHtml(expiredUtc)}</code>.</p>`,
                expired.bookingId
                  ? `<p><strong>Booking ID:</strong> <code>${escapeHtml(expired.bookingId)}</code></p>`
                  : '',
                `<p>The held tickets have been offered to the next eligible attendee in the queue. You can <a href="${safeUrl}">rejoin the waitlist here</a> if the event is still sold out.</p>`,
              ].join(''),
              text: [
                `Hi ${user.name},`,
                `Your 10-minute waitlist offer for ${qtyLabel} of ${expired.eventTitle} (${expired.ticketTypeName}) expired at ${expiredLocal} (${expired.eventTimezone}) / ${expiredUtc}.`,
                expired.bookingId ? `Booking ID: ${expired.bookingId}` : '',
                `The tickets moved to the next person in line. Rejoin: ${eventUrl}`,
              ]
                .filter(Boolean)
                .join('\n'),
            }),
        );
      }
    }

    if (this.rememberDispatchKey(pushKey)) {
      await this.dispatchPushToUser(
        `waitlist expiry push (${expired.waitlistEntryId})`,
        expired.userId,
        {
          title: `Waitlist offer expired: ${expired.eventTitle}`,
          body: `Your hold for ${expired.quantity} × ${expired.ticketTypeName} expired and passed to the next person in line.`,
          data: {
            type: 'waitlist_expired',
            waitlistEntryId: expired.waitlistEntryId,
            eventId: expired.eventId,
            ticketTypeId: expired.ticketTypeId,
            bookingId: expired.bookingId,
            offerExpiresAt: expiredUtc,
          },
        },
      );
    }
  }

  private async loadUserRecipient(
    userId: string,
  ): Promise<{ email: string; name: string } | null> {
    try {
      const [user] = await this.databaseService.db
        .select({ email: users.email, name: users.name })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1);
      return user ?? null;
    } catch (err: unknown) {
      this.logger.warn(
        `Failed to load email recipient for user ${userId}: ${err instanceof Error ? err.message : 'unknown error'}`,
      );
      return null;
    }
  }

  private async dispatchPushToUser(
    label: string,
    userId: string,
    message: {
      title: string;
      body: string;
      data: Record<string, unknown>;
    },
  ): Promise<void> {
    let tokens: Array<{ expoPushToken: string }> = [];
    try {
      tokens = await this.databaseService.db
        .select({ expoPushToken: pushTokens.expoPushToken })
        .from(pushTokens)
        .where(eq(pushTokens.userId, userId));
    } catch (err: unknown) {
      this.logger.warn(
        `Failed to load push tokens for user ${userId}: ${err instanceof Error ? err.message : 'unknown error'}`,
      );
      return;
    }

    for (const token of tokens) {
      await this.withRetry(`${label} token`, () =>
        this.pushSender.send({
          to: token.expoPushToken,
          title: message.title,
          body: message.body,
          data: message.data,
        }),
      );
    }
  }
}
