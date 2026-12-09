
import { Controller, Get } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { DatabaseService } from './database/database.service.js';

@Controller()
export class AppController {
  constructor(private readonly databaseService: DatabaseService) {}

  @Get('health/db')
  async checkDatabase() {
    const result = await this.databaseService.db.execute(
      sql`SELECT current_database() AS database, NOW() AS server_time`,
    );

    return {
      status: 'connected',
      database: result[0]?.database,
      serverTime: result[0]?.server_time,
    };
  }
}
