
import {
  Injectable,
  OnModuleDestroy,
} from '@nestjs/common';

import { ConfigService } from '@nestjs/config';
import {
  createDatabase,
  type Database,
} from '@makemyentry/database';

@Injectable()
export class DatabaseService implements OnModuleDestroy {
  private readonly connection: ReturnType<typeof createDatabase>;

  public readonly db: Database;

  constructor(private readonly configService: ConfigService) {
    const connectionString =
      this.configService.get<string>('DATABASE_URL');

    if (!connectionString) {
      throw new Error('DATABASE_URL is missing');
    }

    this.connection = createDatabase(connectionString);
    this.db = this.connection.db;
  }

  async onModuleDestroy() {
    await this.connection.client.end();
  }
}
