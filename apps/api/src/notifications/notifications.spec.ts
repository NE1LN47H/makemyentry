import { StubEmailSender } from './stub-email.sender.js';
import { StubPushSender } from './stub-push.sender.js';

describe('StubEmailSender', () => {
  it('records sent messages in memory without network calls', async () => {
    const sender = new StubEmailSender();
    await sender.send({
      to: 'user@example.com',
      subject: 'Welcome',
      html: '<p>Hello</p>',
    });

    expect(sender.sentMessages).toHaveLength(1);
    expect(sender.sentMessages[0]?.to).toBe('user@example.com');
    sender.clear();
    expect(sender.sentMessages).toHaveLength(0);
  });
});

describe('StubPushSender', () => {
  it('records sent push notifications in memory without network calls', async () => {
    const sender = new StubPushSender();
    await sender.send({
      to: 'ExponentPushToken[test-token-123]',
      title: 'Ticket Available',
      body: 'Claim in 10 minutes',
      data: { bookingId: 'bk-1' },
    });

    expect(sender.sentMessages).toHaveLength(1);
    expect(sender.sentMessages[0]?.data).toEqual({ bookingId: 'bk-1' });
    sender.clear();
    expect(sender.sentMessages).toHaveLength(0);
  });
});
