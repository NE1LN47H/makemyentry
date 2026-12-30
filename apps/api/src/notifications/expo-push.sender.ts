import { Logger } from '@nestjs/common';
import type { PushSender, SendPushInput } from './push-sender.interface.js';

interface ExpoPushResponse {
  data?: Array<{
    status?: 'ok' | 'error';
    message?: string;
    details?: { error?: string };
  }>;
}

export class ExpoPushSender implements PushSender {
  private readonly logger = new Logger(ExpoPushSender.name);

  constructor(private readonly accessToken?: string) {}

  async send(input: SendPushInput): Promise<void> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };
    if (this.accessToken) {
      headers.Authorization = `Bearer ${this.accessToken}`;
    }

    const response = await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        to: input.to,
        title: input.title,
        body: input.body,
        data: input.data,
        sound: 'default',
      }),
    });

    if (!response.ok) {
      const errorText = await response.text().catch(() => 'Unknown error');
      this.logger.error(
        `Expo push delivery failed (${response.status}): ${errorText}`,
      );
      throw new Error(`Push delivery failed with status ${response.status}`);
    }

    const body = (await response.json().catch(() => null)) as
      | ExpoPushResponse
      | null;
    const ticket = body?.data?.[0];
    if (ticket?.status === 'error') {
      const reason = ticket.details?.error ?? ticket.message ?? 'unknown';
      this.logger.error(`Expo push ticket error: ${reason}`);
      throw new Error(`Expo push ticket error: ${reason}`);
    }
  }
}
