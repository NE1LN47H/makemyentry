import type { ConfigService } from '@nestjs/config';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { vi } from 'vitest';
import type { DatabaseService } from '../database/database.service.js';
import type { EmailSender } from './../notifications/email-sender.interface.js';
import type { PushSender } from './../notifications/push-sender.interface.js';
import { RegisterPushTokenDto } from './dto/register-push-token.dto.js';
import { WaitlistNotificationService } from './waitlist-notification.service.js';

function createDbMock(
  userRows: Array<{ email: string; name: string }> = [
    { email: 'waiter@example.com', name: 'Asha <VIP>' },
  ],
  tokenRows: Array<{ expoPushToken: string }> = [
    { expoPushToken: 'ExponentPushToken[abc123]' },
  ],
) {
  const select = vi
    .fn()
    .mockReturnValueOnce({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          limit: vi.fn().mockResolvedValue(userRows),
        }),
      }),
    })
    .mockReturnValueOnce({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue(tokenRows),
      }),
    });

  return {
    db: { select },
  } as unknown as DatabaseService;
}

function createConfigMock(webUrl = 'https://makemyentry.in/') {
  return {
    get: vi.fn((key: string) =>
      key === 'WEB_APP_URL' ? webUrl : undefined,
    ),
  } as unknown as ConfigService;
}

describe('RegisterPushTokenDto', () => {
  it('accepts valid Expo push tokens and rejects malformed values', async () => {
    const valid = plainToInstance(RegisterPushTokenDto, {
      expoPushToken: 'ExponentPushToken[valid-token-42]',
      platform: 'android',
    });
    expect(await validate(valid)).toHaveLength(0);

    const invalid = plainToInstance(RegisterPushTokenDto, {
      expoPushToken: 'not-an-expo-token',
    });
    expect((await validate(invalid)).length).toBeGreaterThan(0);
  });
});

describe('WaitlistNotificationService', () => {
  const offer = {
    waitlistEntryId: 'wl-offer-1',
    userId: 'user-1',
    eventId: 'evt-1',
    eventTitle: 'Neon Fest <Live>',
    eventStartsAt: new Date('2027-01-20T14:00:00.000Z'),
    eventTimezone: 'Asia/Kolkata',
    ticketTypeId: 'tt-1',
    ticketTypeName: 'VIP & Backstage',
    quantity: 2,
    priceInPaise: 99900,
    bookingId: 'bk-offer-1',
    bookingReference: 'MME-2027-OFFER1',
    offerExpiresAt: new Date('2026-12-30T10:10:00.000Z'),
  };

  it('dispatches escaped offer email and Expo push notification with checkout URL and expiry metadata', async () => {
    const emailSend = vi.fn().mockResolvedValue(undefined);
    const pushSend = vi.fn().mockResolvedValue(undefined);

    const service = new WaitlistNotificationService(
      createDbMock(),
      createConfigMock('https://makemyentry.in/'),
      { send: emailSend } as EmailSender,
      { send: pushSend } as PushSender,
    );

    await service.dispatchOfferNotifications([offer]);
    // Second call for the same entry must be deduplicated
    await service.dispatchOfferNotifications([offer]);

    expect(emailSend).toHaveBeenCalledTimes(1);
    const email = emailSend.mock.calls[0]?.[0] as {
      to: string;
      subject: string;
      html: string;
      text: string;
    };
    expect(email.to).toBe('waiter@example.com');
    expect(email.subject).toContain('Neon Fest <Live>');
    expect(email.html).toContain('https://makemyentry.in/checkout/bk-offer-1');
    expect(email.html).toContain('2026-12-30T10:10:00.000Z');
    expect(email.html).toContain('Asia/Kolkata');
    expect(email.html).toContain('bk-offer-1');
    expect(email.html).toContain('Asha &lt;VIP&gt;');
    expect(email.html).toContain('Neon Fest &lt;Live&gt;');
    expect(email.html).toContain('VIP &amp; Backstage');

    expect(pushSend).toHaveBeenCalledTimes(1);
    const push = pushSend.mock.calls[0]?.[0] as {
      to: string;
      data: Record<string, unknown>;
    };
    expect(push.to).toBe('ExponentPushToken[abc123]');
    expect(push.data).toMatchObject({
      type: 'waitlist_offered',
      waitlistEntryId: 'wl-offer-1',
      bookingId: 'bk-offer-1',
      checkoutPath: '/checkout/bk-offer-1',
      offerExpiresAt: '2026-12-30T10:10:00.000Z',
    });
  });

  it('retries transient email failures and swallows permanent failures without throwing', async () => {
    const emailSend = vi
      .fn()
      .mockRejectedValueOnce(new Error('temporary 503'))
      .mockResolvedValueOnce(undefined);
    const pushSend = vi
      .fn()
      .mockRejectedValue(new Error('push provider down'));

    const service = new WaitlistNotificationService(
      createDbMock(),
      createConfigMock(),
      { send: emailSend } as EmailSender,
      { send: pushSend } as PushSender,
    );

    await expect(
      service.dispatchOfferNotifications([offer]),
    ).resolves.toBeUndefined();

    expect(emailSend).toHaveBeenCalledTimes(2);
    expect(pushSend).toHaveBeenCalledTimes(3);
  });

  it('dispatches expiry notifications for email and push channels', async () => {
    const emailSend = vi.fn().mockResolvedValue(undefined);
    const pushSend = vi.fn().mockResolvedValue(undefined);

    const service = new WaitlistNotificationService(
      createDbMock(),
      createConfigMock('https://makemyentry.in'),
      { send: emailSend } as EmailSender,
      { send: pushSend } as PushSender,
    );

    await service.dispatchExpiryNotifications([
      {
        waitlistEntryId: 'wl-exp-1',
        userId: 'user-1',
        eventId: 'evt-1',
        eventTitle: 'Neon Fest',
        eventTimezone: 'Asia/Kolkata',
        ticketTypeId: 'tt-1',
        ticketTypeName: 'VIP',
        quantity: 1,
        bookingId: 'bk-exp-1',
        expiredAt: new Date('2026-12-30T10:10:00.000Z'),
      },
    ]);

    expect(emailSend).toHaveBeenCalledTimes(1);
    const email = emailSend.mock.calls[0]?.[0] as { subject: string; html: string };
    expect(email.subject).toContain('Waitlist Offer Expired');
    expect(email.html).toContain('https://makemyentry.in/events/evt-1');
    expect(pushSend).toHaveBeenCalledTimes(1);
    const pushPayload = pushSend.mock.calls[0]?.[0] as
      | { data: { type: string } }
      | undefined;
    expect(pushPayload?.data.type).toBe('waitlist_expired');
  });
});
