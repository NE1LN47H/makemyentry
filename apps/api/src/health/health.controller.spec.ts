import { ServiceUnavailableException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { vi } from 'vitest';
import { DatabaseService } from '../database/database.service.js';
import { HealthController } from './health.controller.js';

describe('HealthController', () => {
  let controller: HealthController;
  let executeMock: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    executeMock = vi.fn();

    const moduleRef: TestingModule = await Test.createTestingModule({
      controllers: [HealthController],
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

    controller = moduleRef.get<HealthController>(HealthController);
  });

  it('returns ok for liveness', () => {
    expect(controller.checkLiveness()).toEqual({ status: 'ok' });
  });

  it('returns ok and connected database for readiness without leaking metadata', async () => {
    executeMock.mockResolvedValueOnce([{ '?column?': 1 }]);

    const res = await controller.checkReadiness();

    expect(res).toEqual({ status: 'ok', database: 'connected' });
    expect(executeMock).toHaveBeenCalledTimes(1);
  });

  it('throws ServiceUnavailableException when database query fails', async () => {
    executeMock.mockRejectedValueOnce(new Error('connection refused'));

    await expect(controller.checkReadiness()).rejects.toThrow(
      ServiceUnavailableException,
    );
  });
});
