import { Injectable, Logger } from '@nestjs/common';
import type { EmailSender, SendEmailInput } from './email-sender.interface.js';

@Injectable()
export class StubEmailSender implements EmailSender {
  private readonly logger = new Logger(StubEmailSender.name);
  public readonly sentMessages: SendEmailInput[] = [];

  async send(input: SendEmailInput): Promise<void> {
    this.sentMessages.push(input);
    if (process.env.NODE_ENV !== 'test') {
      this.logger.log(`[StubEmail] To: ${input.to} | Subject: ${input.subject}`);
    }
    return Promise.resolve();
  }

  clear(): void {
    this.sentMessages.length = 0;
  }
}
