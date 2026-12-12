import { StubEmailSender } from './stub-email.sender.js';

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
