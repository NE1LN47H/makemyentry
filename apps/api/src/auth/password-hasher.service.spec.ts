import { PasswordHasherService } from './password-hasher.service.js';

describe('PasswordHasherService', () => {
  let hasher: PasswordHasherService;

  beforeEach(() => {
    hasher = new PasswordHasherService();
  });

  it('hashes passwords with argon2id and verifies matching password', async () => {
    const hash = await hasher.hash('StrongPass!2026');

    expect(hash.startsWith('$argon2id$')).toBe(true);
    await expect(hasher.verify(hash, 'StrongPass!2026')).resolves.toBe(true);
  });

  it('rejects non-matching passwords and malformed hashes', async () => {
    const hash = await hasher.hash('StrongPass!2026');

    await expect(hasher.verify(hash, 'WrongPassword')).resolves.toBe(false);
    await expect(hasher.verify('not-a-valid-hash', 'StrongPass!2026')).resolves.toBe(
      false,
    );
  });
});
