import {
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { refreshSessions, users } from '@makemyentry/database';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { randomBytes, randomUUID } from 'node:crypto';
import { DatabaseService } from '../database/database.service.js';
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
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly passwordHasher: PasswordHasherService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
  ) {}

  async register(dto: RegisterDto): Promise<AuthUserDto> {
    const normalizedEmail = dto.email.trim().toLowerCase();
    const passwordHash = await this.passwordHasher.hash(dto.password);

    try {
      const [created] = await this.databaseService.db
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

      return created;
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException(
          'Unable to complete registration with the provided email',
        );
      }
      throw error;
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
      // Persist family revocation outside the rolled-back path.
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
