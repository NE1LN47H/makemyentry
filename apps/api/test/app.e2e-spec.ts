import {
  Body,
  Controller,
  Get,
  INestApplication,
  NotFoundException,
  Post,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { IsString, MinLength } from 'class-validator';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { vi } from 'vitest';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/app.setup.js';
import { DatabaseService } from './../src/database/database.service.js';

class TestPayloadDto {
  @IsString()
  @MinLength(3)
  name: string;
}

@Controller('test-foundation')
class TestFoundationController {
  @Post('validate')
  validate(@Body() body: TestPayloadDto) {
    return { received: body.name };
  }

  @Get('crash')
  crash() {
    throw new Error('sensitive internal failure');
  }

  @Get('missing')
  missing() {
    throw new NotFoundException('Resource not found');
  }
}

describe('API Foundation (e2e)', () => {
  let app: INestApplication<App>;
  let executeMock: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    process.env.JWT_ACCESS_SECRET ??=
      'test-only-jwt-access-secret-minimum-32-chars';
    executeMock = vi.fn().mockResolvedValue([{ '?column?': 1 }]);

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
      controllers: [TestFoundationController],
    })
      .overrideProvider(DatabaseService)
      .useValue({
        db: {
          execute: executeMock,
        },
      })
      .compile();

    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
  });

  it('serves liveness at GET /api/v1/health', () => {
    return request(app.getHttpServer())
      .get('/api/v1/health')
      .expect(200)
      .expect({ status: 'ok' });
  });

  it('serves readiness at GET /api/v1/health/ready without exposing DB metadata', () => {
    return request(app.getHttpServer())
      .get('/api/v1/health/ready')
      .expect(200)
      .expect({ status: 'ok', database: 'connected' });
  });

  it('returns 503 on GET /api/v1/health/ready when database fails', async () => {
    executeMock.mockRejectedValueOnce(new Error('db down'));

    const res = await request(app.getHttpServer())
      .get('/api/v1/health/ready')
      .expect(503);

    expect(res.body).toEqual({
      statusCode: 503,
      error: 'Service Unavailable',
      message: 'Database unavailable',
      path: '/api/v1/health/ready',
      timestamp: expect.any(String),
    });
  });

  it('does not expose removed /api/v1/health/db or unprefixed /health', async () => {
    await request(app.getHttpServer()).get('/api/v1/health/db').expect(404);
    await request(app.getHttpServer()).get('/health').expect(404);
  });

  it('formats NestJS NotFoundException in normalized error shape', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/test-foundation/missing')
      .expect(404);

    expect(res.body).toEqual({
      statusCode: 404,
      error: 'Not Found',
      message: 'Resource not found',
      path: '/api/v1/test-foundation/missing',
      timestamp: expect.any(String),
    });
  });

  it('rejects unknown DTO properties via global ValidationPipe', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/test-foundation/validate')
      .send({ name: 'Alice', extraField: 'not-allowed' })
      .expect(400);

    expect(res.body).toEqual(
      expect.objectContaining({
        statusCode: 400,
        error: 'Bad Request',
        path: '/api/v1/test-foundation/validate',
      }),
    );
  });

  it('accepts valid DTO payload', () => {
    return request(app.getHttpServer())
      .post('/api/v1/test-foundation/validate')
      .send({ name: 'Alice' })
      .expect(201)
      .expect({ received: 'Alice' });
  });

  it('hides internal error messages on unhandled 500 errors', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/test-foundation/crash')
      .expect(500);

    expect(res.body).toEqual({
      statusCode: 500,
      error: 'Internal Server Error',
      message: 'Internal server error',
      path: '/api/v1/test-foundation/crash',
      timestamp: expect.any(String),
    });
  });

  afterEach(async () => {
    await app.close();
  });
});
