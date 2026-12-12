import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { PasswordHasherService } from './password-hasher.service.js';

@Module({
  controllers: [AuthController],
  providers: [AuthService, PasswordHasherService],
  exports: [AuthService, PasswordHasherService],
})
export class AuthModule {}
