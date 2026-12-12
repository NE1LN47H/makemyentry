import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EMAIL_SENDER } from './email-sender.interface.js';
import { ResendEmailSender } from './resend-email.sender.js';
import { StubEmailSender } from './stub-email.sender.js';

@Global()
@Module({
  providers: [
    StubEmailSender,
    {
      provide: EMAIL_SENDER,
      inject: [ConfigService, StubEmailSender],
      useFactory: (configService: ConfigService, stub: StubEmailSender) => {
        const apiKey = configService.get<string>('RESEND_API_KEY');
        const nodeEnv = configService.get<string>('NODE_ENV');
        const fromEmail =
          configService.get<string>('EMAIL_FROM') ?? 'noreply@makemyentry.in';

        if (apiKey && nodeEnv !== 'test') {
          return new ResendEmailSender(apiKey, fromEmail);
        }

        return stub;
      },
    },
  ],
  exports: [EMAIL_SENDER, StubEmailSender],
})
export class NotificationsModule {}
