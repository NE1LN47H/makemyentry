import { Test, TestingModule } from '@nestjs/testing';
import { vi } from 'vitest';
import { AppController } from './app.controller.js';
import { DatabaseService } from './database/database.service.js';

describe('AppController', () => {
  let appController: AppController;
  let executeMock: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    executeMock = vi.fn();

    const app: TestingModule = await Test.createTestingModule({
      controllers: [AppController],
      providers: [
        {
          provide: DatabaseService,
          useValue: {
            db: {
              execute: executeMock,
            },
          },
        },
      ],
    }).compile();

    appController = app.get<AppController>(AppController);
  });

  describe('checkDatabase', () => {
    it('returns connected status with database name and server time', async () => {
      const serverTime = new Date('2026-12-09T12:00:00.000Z');
      executeMock.mockResolvedValueOnce([
        {
          database: 'makemyentry',
          server_time: serverTime,
        },
      ]);

      await expect(appController.checkDatabase()).resolves.toEqual({
        status: 'connected',
        database: 'makemyentry',
        serverTime,
      });
      expect(executeMock).toHaveBeenCalledTimes(1);
    });

    it('propagates database query errors', async () => {
      executeMock.mockRejectedValueOnce(new Error('connection failed'));

      await expect(appController.checkDatabase()).rejects.toThrow(
        'connection failed',
      );
    });
  });
});
