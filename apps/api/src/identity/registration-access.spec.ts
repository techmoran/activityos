import { requireOrganizationRegistrationApproval as check } from './registration-access';
const original = process.env;
afterEach(() => { process.env = original; });
beforeEach(() => { process.env = {...original}; delete process.env.ACTIVITYOS_REGISTRATION_MODE; delete process.env.ACTIVITYOS_PILOT_OWNER_EMAILS; });
it('preserves development registration without another identity lookup', async () => {
  process.env.NODE_ENV='development'; const email=jest.fn(); await check(email); expect(email).not.toHaveBeenCalled();
});
it.each([undefined,'invalid'])('fails closed in production for mode %s', async mode => {
  process.env.NODE_ENV='production'; if(mode)process.env.ACTIVITYOS_REGISTRATION_MODE=mode;
  await expect(check(async()=> 'owner@example.test')).rejects.toThrow('not available');
});
it('blocks an empty approval list without querying the provider', async () => {
  process.env.ACTIVITYOS_REGISTRATION_MODE='invite-only'; const email=jest.fn();
  await expect(check(email)).rejects.toThrow('invite-only');expect(email).not.toHaveBeenCalled();
});
it('accepts only exact current verified emails, trimming and ignoring case', async () => {
  process.env.ACTIVITYOS_REGISTRATION_MODE='invite-only';process.env.ACTIVITYOS_PILOT_OWNER_EMAILS=' Owner@Example.test,second@example.test ';
  await expect(check(async()=> 'owner@example.test')).resolves.toBeUndefined();
  for(const email of ['other@example.test','owner@example.test.attacker.invalid'])await expect(check(async()=>email)).rejects.toThrow('invite-only');
});
it('does not use cached approval when provider verification fails', async () => {
  process.env.ACTIVITYOS_REGISTRATION_MODE='invite-only';process.env.ACTIVITYOS_PILOT_OWNER_EMAILS='owner@example.test';
  await expect(check(async()=>{throw new Error('Unavailable');})).rejects.toThrow('Unavailable');
});
it('requires deliberate configuration for public production registration', async () => {
  process.env.NODE_ENV='production';process.env.ACTIVITYOS_REGISTRATION_MODE='public';await expect(check(async()=>{throw new Error('unused');})).resolves.toBeUndefined();
});
