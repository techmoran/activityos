import { generateKeyPairSync, sign } from 'node:crypto';
import { ClerkIdentityService } from './clerk-identity.service';

describe('Clerk session verification', () => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const keys = ['CLERK_JWT_KEY', 'CLERK_SECRET_KEY', 'CLERK_PUBLISHABLE_KEY', 'CLERK_ISSUER', 'WEB_ORIGIN'] as const;
  const original = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  const issuer = 'https://clerk-fixture.invalid';
  const origin = 'http://localhost:3000';

  beforeEach(() => {
    // The SDK requires a key-shaped option. The local public key verifies tokens without Clerk network access.
    process.env.CLERK_SECRET_KEY = 'sk_test_fixture_only';
    process.env.CLERK_JWT_KEY = publicKey.export({ type: 'spki', format: 'pem' }).toString();
    process.env.CLERK_PUBLISHABLE_KEY = 'pk_test_' + Buffer.from('clerk-fixture.invalid$').toString('base64url');
    process.env.CLERK_ISSUER = issuer;
    process.env.WEB_ORIGIN = origin;
  });
  afterEach(() => {
    for (const key of keys) {
      if (original[key] === undefined) delete process.env[key];
      else process.env[key] = original[key];
    }
  });

  function jwt(claims: Record<string, string | number | undefined> = {}) {
    const now = Math.floor(Date.now() / 1000);
    const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const input = encode({ alg: 'RS256', typ: 'JWT', kid: 'fixture-key', cat: 'cl_B7d4PD111AAA' }) + '.' +
      encode({ iss: issuer, azp: origin, sub: 'user_fixture', sid: 'sess_fixture', iat: now, nbf: now - 1, exp: now + 60, ...claims });
    return 'Bearer ' + input + '.' + sign('RSA-SHA256', Buffer.from(input), privateKey).toString('base64url');
  }

  it('uses the Clerk SDK to validate a signed session and derives only the immutable identity', async () => {
    await expect(new ClerkIdentityService().authenticate(jwt())).resolves.toEqual({
      provider: 'clerk', issuer, subject: 'user_fixture'
    });
  });

  it.each([
    { azp: 'https://other.invalid' }, { iss: 'https://other.invalid' },
    { exp: 1 }, { sts: 'pending' }, { sid: '' }
  ])('rejects an otherwise signed session with invalid claims: %j', async claims => {
    await expect(new ClerkIdentityService().authenticate(jwt(claims))).rejects.toMatchObject({ status: 401 });
  });

  it('rejects an invalid signature and an absent token', async () => {
    const valid = jwt();
    const invalid = valid.slice(0, valid.lastIndexOf('.') + 1) + Buffer.from('bad signature').toString('base64url');
    await expect(new ClerkIdentityService().authenticate(invalid)).rejects.toMatchObject({ status: 401 });
    await expect(new ClerkIdentityService().authenticate(undefined)).rejects.toMatchObject({ status: 401 });
  });
});
