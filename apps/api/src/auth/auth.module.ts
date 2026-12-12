import { Logger, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { randomBytes } from 'node:crypto';
import {
  DEFAULT_ACCESS_TTL_SECONDS,
  DEFAULT_JWT_AUDIENCE,
  DEFAULT_JWT_ISSUER,
} from './auth.constants.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { JwtAuthGuard } from './guards/jwt-auth.guard.js';
import { PasswordHasherService } from './password-hasher.service.js';

const authLogger = new Logger('AuthModule');

@Module({
  imports: [
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => {
        let secret = configService.get<string>('JWT_ACCESS_SECRET');
        if (!secret) {
          if (configService.get<string>('NODE_ENV') === 'production') {
            throw new Error('JWT_ACCESS_SECRET is missing');
          }
          secret = randomBytes(32).toString('hex');
          authLogger.warn(
            'JWT_ACCESS_SECRET is not set; using ephemeral dev secret for this process',
          );
        }
        const ttl = Number(
          configService.get<string>('JWT_ACCESS_TTL_SECONDS') ??
            DEFAULT_ACCESS_TTL_SECONDS,
        );
        return {
          secret,
          signOptions: {
            issuer:
              configService.get<string>('JWT_ISSUER') ?? DEFAULT_JWT_ISSUER,
            audience:
              configService.get<string>('JWT_AUDIENCE') ?? DEFAULT_JWT_AUDIENCE,
            expiresIn: ttl,
          },
        };
      },
    }),
  ],
  controllers: [AuthController],
  providers: [AuthService, PasswordHasherService, JwtAuthGuard],
  exports: [AuthService, PasswordHasherService, JwtAuthGuard, JwtModule],
})
export class AuthModule {}
