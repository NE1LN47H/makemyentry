import {
  registerDecorator,
  type ValidationOptions,
} from 'class-validator';

export function isValidIanaTimezone(value: unknown): boolean {
  if (typeof value !== 'string' || value.trim().length === 0) {
    return false;
  }
  try {
    Intl.DateTimeFormat(undefined, { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export function IsIanaTimezone(validationOptions?: ValidationOptions) {
  return function (object: object, propertyName: string) {
    registerDecorator({
      name: 'isIanaTimezone',
      target: object.constructor,
      propertyName,
      options: {
        message: `${propertyName} must be a valid IANA timezone (e.g. Asia/Kolkata)`,
        ...validationOptions,
      },
      validator: {
        validate(value: unknown) {
          return isValidIanaTimezone(value);
        },
      },
    });
  };
}
