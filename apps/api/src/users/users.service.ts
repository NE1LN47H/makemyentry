import { Injectable, NotFoundException } from '@nestjs/common';
import { users } from '@makemyentry/database';
import { eq } from 'drizzle-orm';
import type { AuthUserDto } from '../auth/dto/auth-user.dto.js';
import { DatabaseService } from '../database/database.service.js';
import type { UpdateProfileDto } from './dto/update-profile.dto.js';

@Injectable()
export class UsersService {
  constructor(private readonly databaseService: DatabaseService) {}

  async getMe(userId: string): Promise<AuthUserDto> {
    const [user] = await this.databaseService.db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        imageUrl: users.imageUrl,
        emailVerifiedAt: users.emailVerifiedAt,
        createdAt: users.createdAt,
      })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    if (!user) {
      throw new NotFoundException('User not found');
    }

    return user;
  }

  async updateMe(userId: string, dto: UpdateProfileDto): Promise<AuthUserDto> {
    const updates: { name?: string; imageUrl?: string } = {};
    if (dto.name !== undefined) {
      updates.name = dto.name.trim();
    }
    if (dto.imageUrl !== undefined) {
      updates.imageUrl = dto.imageUrl;
    }

    if (Object.keys(updates).length === 0) {
      return this.getMe(userId);
    }

    const [updated] = await this.databaseService.db
      .update(users)
      .set(updates)
      .where(eq(users.id, userId))
      .returning({
        id: users.id,
        name: users.name,
        email: users.email,
        imageUrl: users.imageUrl,
        emailVerifiedAt: users.emailVerifiedAt,
        createdAt: users.createdAt,
      });

    if (!updated) {
      throw new NotFoundException('User not found');
    }

    return updated;
  }
}
