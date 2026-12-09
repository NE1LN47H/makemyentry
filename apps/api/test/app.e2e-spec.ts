import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { vi } from 'vitest';
import { AppModule } from './../src/app.module.js';
import { DatabaseService } from './../src/database/database.service.js';

describe('AppController (e2e)', () => {
  let app: INestApplication<App>;
  let executeMock: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    executeMock = vi.fn().mockResolvedValue([
      {
        database: 'makemyentry_test',
        server_time: '2026-12-09T12:00:00.000Z',
      },
    ]);

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(DatabaseService)
      .useValue({
        db: {
          execute: executeMock,
        },
      })
      .compile();

    app = moduleFixture.createNestApplication();
    await app.init();
  });

  it('/health/db (GET)', () => {
    return request(app.getHttpServer())
      .get('/health/db')
      .expect(200)
      .expect({
        status: 'connected',
        database: 'makemyentry_test',
        serverTime: '2026-12-09T12:00:00.000Z',
      });
  });

  afterEach(async () => {
    await app.close();
  });
});
