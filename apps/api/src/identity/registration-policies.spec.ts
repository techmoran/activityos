import { registrationPolicies } from './registration-policies';

const local = {
  NODE_ENV: 'development', ACTIVITYOS_LOCAL_POLICIES: 'true', WEB_ORIGIN: 'http://localhost:3000'
};
let previous: NodeJS.ProcessEnv;
beforeEach(() => { previous = process.env; process.env = { ...local }; });
afterEach(() => { process.env = previous; });

it('enables the fixed local revisions on the configured development origin', () => {
  expect(registrationPolicies()).toEqual({
    terms: { url: 'http://localhost:3000/dev-policies/terms', version: 'local-terms-v1' },
    privacy: { url: 'http://localhost:3000/dev-policies/privacy', version: 'local-privacy-v1' }
  });
});

it('requires development mode, opt-in and localhost', () => {
  for (const overrides of [{ NODE_ENV: 'production' }, { ACTIVITYOS_LOCAL_POLICIES: 'false' }, { WEB_ORIGIN: 'https://example.com' }]) {
    process.env = { ...local, ...overrides };
    expect(registrationPolicies()).toBeNull();
  }
});

it('fails closed for incomplete or insecure published settings and accepts complete HTTPS policies', () => {
  process.env.ACTIVITYOS_TERMS_URL = 'https://example.com/terms';
  expect(registrationPolicies()).toBeNull();
  Object.assign(process.env, {
    NODE_ENV: 'production', ACTIVITYOS_TERMS_VERSION: 'terms-2',
    ACTIVITYOS_PRIVACY_URL: 'http://example.com/privacy', ACTIVITYOS_PRIVACY_VERSION: 'privacy-2'
  });
  expect(registrationPolicies()).toBeNull();
  process.env.ACTIVITYOS_PRIVACY_URL = 'https://example.com/privacy';
  expect(registrationPolicies()?.privacy.version).toBe('privacy-2');
});
