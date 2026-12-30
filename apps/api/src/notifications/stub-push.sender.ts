import { Injectable, Logger } from '@nestjs/common';
import type { PushSender, SendPushInput } from './push-sender.interface.js';

@Injectable()
export class StubPushSender implements PushSender {
  private readonly logger = new Logger(StubPushSender.name);
  public readonly sentMessages: SendPushInput[] = [];

  async send(input: SendPushInput): Promise<void> {
    this.sentMessages.push(input);
    if (process.env.NODE_ENV !== 'test') {
      this.logger.log(`[StubPush] To: ${input.to} | Title: ${input.title}`);
    }
    return Promise.resolve();
  }

  clear(): void {
    this.sentMessages.length = 0;
  }
}
