import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EMAIL_SENDER } from './email-sender.interface.js';
import { ExpoPushSender } from './expo-push.sender.js';
import { PUSH_SENDER } from './push-sender.interface.js';
import { ResendEmailSender } from './resend-email.sender.js';
import { StubEmailSender } from './stub-email.sender.js';
import { StubPushSender } from './stub-push.sender.js';

@Global()
@Module({
  providers: [
    StubEmailSender,
    StubPushSender,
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
    {
      provide: PUSH_SENDER,
      inject: [ConfigService, StubPushSender],
      useFactory: (configService: ConfigService, stub: StubPushSender) => {
        const nodeEnv = configService.get<string>('NODE_ENV');
        const enabled =
          configService.get<string>('EXPO_PUSH_ENABLED') === 'true';
        const accessToken = configService.get<string>('EXPO_ACCESS_TOKEN');

        if ((enabled || accessToken) && nodeEnv !== 'test') {
          return new ExpoPushSender(accessToken);
        }

        return stub;
      },
    },
  ],
  exports: [EMAIL_SENDER, StubEmailSender, PUSH_SENDER, StubPushSender],
})
export class NotificationsModule {}
