import { ArgumentsHost, BadRequestException, HttpStatus } from '@nestjs/common';
import { vi } from 'vitest';
import { AllExceptionsFilter } from './all-exceptions.filter.js';

describe('AllExceptionsFilter', () => {
  let filter: AllExceptionsFilter;
  let jsonMock: ReturnType<typeof vi.fn>;
  let statusMock: ReturnType<typeof vi.fn>;
  let mockHost: ArgumentsHost;

  beforeEach(() => {
    filter = new AllExceptionsFilter();
    jsonMock = vi.fn();
    statusMock = vi.fn().mockReturnValue({ json: jsonMock });

    mockHost = {
      switchToHttp: () => ({
        getResponse: () => ({ status: statusMock }),
        getRequest: () => ({ method: 'GET', url: '/api/v1/test' }),
      }),
    } as unknown as ArgumentsHost;
  });

  it('formats HttpException with validation message array', () => {
    const exception = new BadRequestException(['email must be an email']);

    filter.catch(exception, mockHost);

    expect(statusMock).toHaveBeenCalledWith(HttpStatus.BAD_REQUEST);
    expect(jsonMock).toHaveBeenCalledWith(
      expect.objectContaining({
        statusCode: 400,
        error: 'Bad Request',
        message: ['email must be an email'],
        path: '/api/v1/test',
        timestamp: expect.any(String),
      }),
    );
  });

  it('returns generic 500 without leaking internal error details or stack', () => {
    const exception = new Error('secret database password leaked');

    filter.catch(exception, mockHost);

    expect(statusMock).toHaveBeenCalledWith(HttpStatus.INTERNAL_SERVER_ERROR);
    const payload = jsonMock.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(payload).toEqual({
      statusCode: 500,
      error: 'Internal Server Error',
      message: 'Internal server error',
      path: '/api/v1/test',
      timestamp: expect.any(String),
    });
    expect(JSON.stringify(payload)).not.toContain('secret database');
    expect(payload.stack).toBeUndefined();
  });
});
