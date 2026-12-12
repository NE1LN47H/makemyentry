import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { authTokens, refreshSessions, users } from '@makemyentry/database';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { randomBytes, randomUUID } from 'node:crypto';
import { DatabaseService } from '../database/database.service.js';
import {
  EMAIL_SENDER,
  type EmailSender,
} from '../notifications/email-sender.interface.js';
import {
  DEFAULT_REFRESH_TTL_DAYS,
  hashOpaqueToken,
} from './auth.constants.js';
import type { AuthUserDto } from './dto/auth-user.dto.js';
import type { LoginDto } from './dto/login.dto.js';
import type { RegisterDto } from './dto/register.dto.js';
import { PasswordHasherService } from './password-hasher.service.js';

export interface LoginResult {
  accessToken: string;
  refreshToken: string;
  refreshExpiresAt: Date;
  user: AuthUserDto;
}

export interface SessionMetadata {
  userAgent?: string;
  ipAddress?: string;
}

function isUniqueViolation(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }
  const err = error as { code?: unknown; cause?: { code?: unknown } };
  return err.code === '23505' || err.cause?.code === '23505';
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly databaseService: DatabaseService,
    private readonly passwordHasher: PasswordHasherService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    @Inject(EMAIL_SENDER) private readonly emailSender: EmailSender,
  ) {}

  private getWebAppUrl(): string {
    return (
      this.configService.get<string>('WEB_APP_URL') ?? 'http://localhost:3000'
    ).replace(/\/+$/, '');
  }

  private async createAuthToken(
    userId: string,
    type: 'email_verification' | 'password_reset',
    ttlMs: number,
  ): Promise<string> {
    const rawToken = randomBytes(32).toString('base64url');
    const tokenHash = hashOpaqueToken(rawToken);
    const expiresAt = new Date(Date.now() + ttlMs);

    await this.databaseService.db.insert(authTokens).values({
      userId,
      type,
      tokenHash,
      expiresAt,
    });

    return rawToken;
  }

  private async sendVerificationEmail(
    userId: string,
    email: string,
    name: string,
  ): Promise<void> {
    const token = await this.createAuthToken(
      userId,
      'email_verification',
      24 * 60 * 60 * 1000,
    );
    const verifyUrl = `${this.getWebAppUrl()}/verify-email?token=${encodeURIComponent(token)}`;

    try {
      await this.emailSender.send({
        to: email,
        subject: 'Verify your MakeMyEntry email',
        html: `<p>Hi ${name},</p><p>Verify your email address by opening <a href="${verifyUrl}">this link</a>.</p>`,
        text: `Hi ${name}, verify your MakeMyEntry email: ${verifyUrl}`,
      });
    } catch (error) {
      this.logger.warn(
        `Failed to send verification email for user ${userId}: ${error instanceof Error ? error.message : 'unknown error'}`,
      );
    }
  }

  async register(dto: RegisterDto): Promise<AuthUserDto> {
    const normalizedEmail = dto.email.trim().toLowerCase();
    const passwordHash = await this.passwordHasher.hash(dto.password);

    let created: AuthUserDto;
    try {
      const [row] = await this.databaseService.db
        .insert(users)
        .values({
          name: dto.name.trim(),
          email: normalizedEmail,
          passwordHash,
        })
        .returning({
          id: users.id,
          name: users.name,
          email: users.email,
          imageUrl: users.imageUrl,
          emailVerifiedAt: users.emailVerifiedAt,
          createdAt: users.createdAt,
        });
      created = row;
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException(
          'Unable to complete registration with the provided email',
        );
      }
      throw error;
    }

    await this.sendVerificationEmail(created.id, created.email, created.name);
    return created;
  }

  async resendVerification(email: string): Promise<void> {
    const normalizedEmail = email.trim().toLowerCase();
    const [user] = await this.databaseService.db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        emailVerifiedAt: users.emailVerifiedAt,
      })
      .from(users)
      .where(sql`lower(${users.email}) = ${normalizedEmail}`)
      .limit(1);

    if (!user || user.emailVerifiedAt !== null) {
      return;
    }

    await this.sendVerificationEmail(user.id, user.email, user.name);
  }

  async verifyEmail(rawToken: string): Promise<void> {
    const tokenHash = hashOpaqueToken(rawToken);
    const now = new Date();

    const verified = await this.databaseService.db.transaction(async (tx) => {
      const [tokenRow] = await tx
        .select()
        .from(authTokens)
        .where(
          and(
            eq(authTokens.tokenHash, tokenHash),
            eq(authTokens.type, 'email_verification'),
          ),
        )
        .limit(1);

      if (!tokenRow || tokenRow.usedAt !== null || tokenRow.expiresAt <= now) {
        return false;
      }

      const consumed = await tx
        .update(authTokens)
        .set({ usedAt: now })
        .where(and(eq(authTokens.id, tokenRow.id), isNull(authTokens.usedAt)))
        .returning({ id: authTokens.id });

      if (consumed.length === 0) {
        return false;
      }

      await tx
        .update(users)
        .set({ emailVerifiedAt: now })
        .where(eq(users.id, tokenRow.userId));

      return true;
    });

    if (!verified) {
      throw new BadRequestException('Invalid or expired verification token');
    }
  }

  async forgotPassword(email: string): Promise<void> {
    const normalizedEmail = email.trim().toLowerCase();
    const [user] = await this.databaseService.db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
      })
      .from(users)
      .where(sql`lower(${users.email}) = ${normalizedEmail}`)
      .limit(1);

    if (!user) {
      return;
    }

    const token = await this.createAuthToken(
      user.id,
      'password_reset',
      60 * 60 * 1000,
    );
    const resetUrl = `${this.getWebAppUrl()}/reset-password?token=${encodeURIComponent(token)}`;

    try {
      await this.emailSender.send({
        to: user.email,
        subject: 'Reset your MakeMyEntry password',
        html: `<p>Hi ${user.name},</p><p>Reset your password using <a href="${resetUrl}">this link</a>. It expires in 1 hour.</p>`,
        text: `Hi ${user.name}, reset your MakeMyEntry password (expires in 1 hour): ${resetUrl}`,
      });
    } catch (error) {
      this.logger.warn(
        `Failed to send password reset email for user ${user.id}: ${error instanceof Error ? error.message : 'unknown error'}`,
      );
    }
  }

  async resetPassword(rawToken: string, newPassword: string): Promise<void> {
    const tokenHash = hashOpaqueToken(rawToken);
    const now = new Date();
    const newPasswordHash = await this.passwordHasher.hash(newPassword);

    const resetDone = await this.databaseService.db.transaction(async (tx) => {
      const [tokenRow] = await tx
        .select()
        .from(authTokens)
        .where(
          and(
            eq(authTokens.tokenHash, tokenHash),
            eq(authTokens.type, 'password_reset'),
          ),
        )
        .limit(1);

      if (!tokenRow || tokenRow.usedAt !== null || tokenRow.expiresAt <= now) {
        return false;
      }

      const consumed = await tx
        .update(authTokens)
        .set({ usedAt: now })
        .where(and(eq(authTokens.id, tokenRow.id), isNull(authTokens.usedAt)))
        .returning({ id: authTokens.id });

      if (consumed.length === 0) {
        return false;
      }

      await tx
        .update(users)
        .set({ passwordHash: newPasswordHash })
        .where(eq(users.id, tokenRow.userId));

      await tx
        .update(refreshSessions)
        .set({ revokedAt: now })
        .where(
          and(
            eq(refreshSessions.userId, tokenRow.userId),
            isNull(refreshSessions.revokedAt),
          ),
        );

      return true;
    });

    if (!resetDone) {
      throw new BadRequestException('Invalid or expired password reset token');
    }
  }

  async login(
    dto: LoginDto,
    metadata: SessionMetadata = {},
  ): Promise<LoginResult> {
    const normalizedEmail = dto.email.trim().toLowerCase();

    const [user] = await this.databaseService.db
      .select()
      .from(users)
      .where(sql`lower(${users.email}) = ${normalizedEmail}`)
      .limit(1);

    if (!user || !user.passwordHash) {
      throw new UnauthorizedException('Invalid email or password');
    }

    const passwordValid = await this.passwordHasher.verify(
      user.passwordHash,
      dto.password,
    );
    if (!passwordValid) {
      throw new UnauthorizedException('Invalid email or password');
    }

    const refreshToken = randomBytes(48).toString('base64url');
    const tokenHash = hashOpaqueToken(refreshToken);
    const ttlDays = Number(
      this.configService.get<string>('REFRESH_TOKEN_TTL_DAYS') ??
        DEFAULT_REFRESH_TTL_DAYS,
    );
    const refreshExpiresAt = new Date(
      Date.now() + ttlDays * 24 * 60 * 60 * 1000,
    );

    await this.databaseService.db.insert(refreshSessions).values({
      userId: user.id,
      familyId: randomUUID(),
      tokenHash,
      expiresAt: refreshExpiresAt,
      userAgent: metadata.userAgent?.slice(0, 500),
      ipAddress: metadata.ipAddress?.slice(0, 45),
    });

    const accessToken = await this.jwtService.signAsync({
      sub: user.id,
      type: 'access',
    });

    return {
      accessToken,
      refreshToken,
      refreshExpiresAt,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        imageUrl: user.imageUrl,
        emailVerifiedAt: user.emailVerifiedAt,
        createdAt: user.createdAt,
      },
    };
  }

  async refresh(
    rawRefreshToken: string | undefined,
    metadata: SessionMetadata = {},
  ): Promise<LoginResult> {
    if (!rawRefreshToken) {
      throw new UnauthorizedException('Refresh token is missing');
    }

    const tokenHash = hashOpaqueToken(rawRefreshToken);
    const now = new Date();
    const ttlDays = Number(
      this.configService.get<string>('REFRESH_TOKEN_TTL_DAYS') ??
        DEFAULT_REFRESH_TTL_DAYS,
    );
    const nextExpiresAt = new Date(
      now.getTime() + ttlDays * 24 * 60 * 60 * 1000,
    );
    const nextRefreshToken = randomBytes(48).toString('base64url');
    const nextTokenHash = hashOpaqueToken(nextRefreshToken);
    const nextSessionId = randomUUID();

    const result = await this.databaseService.db.transaction(async (tx) => {
      const [session] = await tx
        .select()
        .from(refreshSessions)
        .where(eq(refreshSessions.tokenHash, tokenHash))
        .limit(1);

      if (!session) {
        throw new UnauthorizedException('Invalid refresh session');
      }

      if (session.revokedAt !== null) {
        return { kind: 'reuse' as const, familyId: session.familyId };
      }

      if (session.expiresAt <= now) {
        await tx
          .update(refreshSessions)
          .set({ revokedAt: now })
          .where(eq(refreshSessions.id, session.id));
        return { kind: 'expired' as const };
      }

      const [user] = await tx
        .select()
        .from(users)
        .where(eq(users.id, session.userId))
        .limit(1);

      if (!user) {
        throw new UnauthorizedException('Invalid refresh session');
      }

      await tx.insert(refreshSessions).values({
        id: nextSessionId,
        userId: user.id,
        familyId: session.familyId,
        tokenHash: nextTokenHash,
        expiresAt: nextExpiresAt,
        userAgent: metadata.userAgent?.slice(0, 500),
        ipAddress: metadata.ipAddress?.slice(0, 45),
      });

      const updated = await tx
        .update(refreshSessions)
        .set({
          revokedAt: now,
          replacedBySessionId: nextSessionId,
        })
        .where(
          and(
            eq(refreshSessions.id, session.id),
            isNull(refreshSessions.revokedAt),
          ),
        )
        .returning({ id: refreshSessions.id });

      if (updated.length === 0) {
        throw new UnauthorizedException('Refresh session already rotated');
      }

      return { kind: 'ok' as const, user };
    });

    if (result.kind === 'reuse') {
      await this.databaseService.db
        .update(refreshSessions)
        .set({ revokedAt: now })
        .where(
          and(
            eq(refreshSessions.familyId, result.familyId),
            isNull(refreshSessions.revokedAt),
          ),
        );
      throw new UnauthorizedException('Refresh token reuse detected');
    }

    if (result.kind === 'expired') {
      throw new UnauthorizedException('Refresh session expired');
    }

    const user = result.user;
    const accessToken = await this.jwtService.signAsync({
      sub: user.id,
      type: 'access',
    });

    return {
      accessToken,
      refreshToken: nextRefreshToken,
      refreshExpiresAt: nextExpiresAt,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        imageUrl: user.imageUrl,
        emailVerifiedAt: user.emailVerifiedAt,
        createdAt: user.createdAt,
      },
    };
  }

  async logout(rawRefreshToken: string | undefined): Promise<void> {
    if (!rawRefreshToken) {
      return;
    }

    const tokenHash = hashOpaqueToken(rawRefreshToken);
    await this.databaseService.db
      .update(refreshSessions)
      .set({ revokedAt: new Date() })
      .where(
        and(
          eq(refreshSessions.tokenHash, tokenHash),
          isNull(refreshSessions.revokedAt),
        ),
      );
  }
}
