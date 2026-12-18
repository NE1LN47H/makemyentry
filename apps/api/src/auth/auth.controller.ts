import {
  Body,
  Controller,
  ForbiddenException,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { REFRESH_COOKIE_NAME, REFRESH_COOKIE_PATH } from './auth.constants.js';
import { AuthService } from './auth.service.js';
import type { AuthUserDto } from './dto/auth-user.dto.js';
import { ForgotPasswordDto } from './dto/forgot-password.dto.js';
import { LoginDto } from './dto/login.dto.js';
import { RefreshTokenDto } from './dto/refresh-token.dto.js';
import { RegisterDto } from './dto/register.dto.js';
import { ResetPasswordDto } from './dto/reset-password.dto.js';
import { VerifyEmailDto } from './dto/verify-email.dto.js';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly configService: ConfigService,
  ) {}

  private assertAllowedOrigin(req: Request): void {
    const origin = req.get('origin');
    if (!origin) {
      return;
    }

    const allowed = (
      this.configService.get<string>('CORS_ORIGIN') ?? 'http://localhost:3000'
    )
      .split(',')
      .map((o) => o.trim())
      .filter(Boolean);

    if (!allowed.includes(origin)) {
      throw new ForbiddenException('Invalid request origin');
    }
  }

  private isMobileClient(req: Request): boolean {
    return req.get('x-client-platform')?.toLowerCase() === 'mobile';
  }

  private setRefreshCookie(
    res: Response,
    refreshToken: string,
    expiresAt: Date,
  ): void {
    const isProd = this.configService.get<string>('NODE_ENV') === 'production';

    res.cookie(REFRESH_COOKIE_NAME, refreshToken, {
      httpOnly: true,
      sameSite: 'lax',
      secure: isProd,
      path: REFRESH_COOKIE_PATH,
      expires: expiresAt,
    });
  }

  @Post('register')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @HttpCode(HttpStatus.CREATED)
  async register(@Body() dto: RegisterDto): Promise<{ user: AuthUserDto }> {
    const user = await this.authService.register(dto);
    return { user };
  }

  @Post('login')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  async login(
    @Body() dto: LoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ accessToken: string; refreshToken?: string; user: AuthUserDto }> {
    const result = await this.authService.login(dto, {
      userAgent: req.get('user-agent'),
      ipAddress: req.ip,
    });

    this.setRefreshCookie(res, result.refreshToken, result.refreshExpiresAt);

    return {
      accessToken: result.accessToken,
      ...(this.isMobileClient(req) ? { refreshToken: result.refreshToken } : {}),
      user: result.user,
    };
  }

  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  async refresh(
    @Body() dto: RefreshTokenDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ accessToken: string; refreshToken?: string; user: AuthUserDto }> {
    this.assertAllowedOrigin(req);

    const cookies = req.cookies as Record<string, string | undefined> | undefined;
    const rawRefreshToken =
      cookies?.[REFRESH_COOKIE_NAME] ?? dto?.refreshToken;

    const result = await this.authService.refresh(rawRefreshToken, {
      userAgent: req.get('user-agent'),
      ipAddress: req.ip,
    });

    this.setRefreshCookie(res, result.refreshToken, result.refreshExpiresAt);

    return {
      accessToken: result.accessToken,
      ...(this.isMobileClient(req) ? { refreshToken: result.refreshToken } : {}),
      user: result.user,
    };
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  async logout(
    @Body() dto: RefreshTokenDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ success: true }> {
    this.assertAllowedOrigin(req);

    const cookies = req.cookies as Record<string, string | undefined> | undefined;
    const rawRefreshToken =
      cookies?.[REFRESH_COOKIE_NAME] ?? dto?.refreshToken;

    await this.authService.logout(rawRefreshToken);

    res.clearCookie(REFRESH_COOKIE_NAME, {
      httpOnly: true,
      sameSite: 'lax',
      secure: this.configService.get<string>('NODE_ENV') === 'production',
      path: REFRESH_COOKIE_PATH,
    });

    return { success: true };
  }

  @Post('verify-email')
  @HttpCode(HttpStatus.OK)
  async verifyEmail(@Body() dto: VerifyEmailDto): Promise<{ success: true }> {
    await this.authService.verifyEmail(dto.token);
    return { success: true };
  }

  @Post('resend-verification')
  @HttpCode(HttpStatus.OK)
  async resendVerification(
    @Body() dto: ForgotPasswordDto,
  ): Promise<{ success: true }> {
    await this.authService.resendVerification(dto.email);
    return { success: true };
  }

  @Post('forgot-password')
  @HttpCode(HttpStatus.OK)
  async forgotPassword(
    @Body() dto: ForgotPasswordDto,
  ): Promise<{ success: true }> {
    await this.authService.forgotPassword(dto.email);
    return { success: true };
  }

  @Post('reset-password')
  @HttpCode(HttpStatus.OK)
  async resetPassword(
    @Body() dto: ResetPasswordDto,
  ): Promise<{ success: true }> {
    await this.authService.resetPassword(dto.token, dto.newPassword);
    return { success: true };
  }
}
