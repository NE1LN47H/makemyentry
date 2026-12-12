import {
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { refreshSessions, users } from '@makemyentry/database';
import { sql } from 'drizzle-orm';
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
}
