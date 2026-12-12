import { ConflictException, Injectable } from '@nestjs/common';
import { users } from '@makemyentry/database';
import { DatabaseService } from '../database/database.service.js';
import type { AuthUserDto } from './dto/auth-user.dto.js';
import type { RegisterDto } from './dto/register.dto.js';
import { PasswordHasherService } from './password-hasher.service.js';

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
}
