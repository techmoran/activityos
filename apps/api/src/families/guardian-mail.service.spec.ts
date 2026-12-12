import { GuardianMailAdapter, GuardianMailWorker } from './guardian-mail.service';
import { invitationLink } from './guardian-invitation';
const original = { ...process.env };
const message = { id: '11111111-1111-4111-8111-111111111111', recipient: 'parent@example.test', organization: 'Fixture Studio' };
let send: jest.Mock;
beforeEach(() => {
 process.env = { ...original, NODE_ENV: 'test', GUARDIAN_MAIL_MODE: 'resend', GUARDIAN_INVITATION_ORIGIN: 'https://fixture.example.test', GUARDIAN_INVITATION_SECRET: 'fixture-signing-secret-at-least-32-characters', RESEND_API_KEY: 're_fixture_not_real', RESEND_FROM: 'ActivityOS <notifications@notify.anymanyclass.com>' };
 send = jest.fn(async () => ({ ok: true, json: async () => ({ id: 'provider-message' }) }));
 jest.spyOn(globalThis, 'fetch').mockImplementation(send);
});
afterEach(() => { process.env = { ...original }; jest.restoreAllMocks(); });
it('sends the approved sender and signed invitation with a stable Resend key', async () => {
 const adapter = new GuardianMailAdapter();expect(await adapter.send(message)).toEqual({ provider: 'resend', id: 'provider-message' });
 const [url, options] = send.mock.calls[0];expect(url).toBe('https://api.resend.com/emails');expect(options.redirect).toBe('error');expect(options.headers['Idempotency-Key']).toBe('guardian-invitation/' + message.id);
 expect(JSON.parse(options.body)).toMatchObject({ from: process.env.RESEND_FROM, to: [message.recipient], subject: 'Your ActivityOS parent invitation' });expect(JSON.parse(options.body).text).toContain(invitationLink(message.id));
 await adapter.send(message);expect(send.mock.calls[1][1].body).toBe(options.body);expect(send.mock.calls[1][1].headers['Idempotency-Key']).toBe(options.headers['Idempotency-Key']);
});
it('leaves preview invitations queued without claiming or delivering them', async () => {
 Object.assign(process.env, { NODE_ENV: 'development', GUARDIAN_MAIL_MODE: 'preview', WEB_ORIGIN: 'http://localhost:3000' });const db = { $queryRaw: jest.fn(), $executeRaw: jest.fn() };
 await new GuardianMailAdapter().send(message);await new GuardianMailWorker(db as never, new GuardianMailAdapter()).drain();expect(send).not.toHaveBeenCalled();expect(db.$queryRaw).not.toHaveBeenCalled();expect(db.$executeRaw).not.toHaveBeenCalled();
});
it.each([401, 429, 500])('rejects provider HTTP %s without leaking response details', async status => {send.mockResolvedValue({ ok: false, status });await expect(new GuardianMailAdapter().send(message)).rejects.toThrow('Invitation delivery failed.');});
it('requires a successful provider receipt', async () => {send.mockResolvedValue({ ok: true, json: async () => ({}) });await expect(new GuardianMailAdapter().send(message)).rejects.toThrow('receipt is missing');});
it('preserves the same key after a lost response for a safe retry', async () => {send.mockRejectedValueOnce(new Error('connection lost'));const adapter=new GuardianMailAdapter();await expect(adapter.send(message)).rejects.toThrow('connection lost');await adapter.send(message);expect(send.mock.calls[0][1].headers['Idempotency-Key']).toBe(send.mock.calls[1][1].headers['Idempotency-Key']);});
it('rejects missing configuration before contacting Resend', async () => {delete process.env.RESEND_API_KEY;await expect(new GuardianMailAdapter().send(message)).rejects.toThrow('not configured');expect(send).not.toHaveBeenCalled();});
it('allows localhost links only in matching local development', () => {process.env.GUARDIAN_INVITATION_ORIGIN='http://localhost:3000';expect(()=>invitationLink(message.id)).toThrow();Object.assign(process.env,{NODE_ENV:'development',WEB_ORIGIN:'http://localhost:3000'});expect(invitationLink(message.id)).toContain('http://localhost:3000/family/invite#');process.env.NODE_ENV='production';expect(()=>invitationLink(message.id)).toThrow();});
it('keeps the existing HTTPS webhook and idempotency contract', async () => {Object.assign(process.env,{GUARDIAN_MAIL_MODE:'webhook',GUARDIAN_MAIL_WEBHOOK_URL:'https://fixture.example.test/mail',GUARDIAN_MAIL_WEBHOOK_SECRET:'fixture-only'});await new GuardianMailAdapter().send(message);expect(send.mock.calls[0][0].href).toBe('https://fixture.example.test/mail');expect(send.mock.calls[0][1].headers['Idempotency-Key']).toBe(message.id);});
