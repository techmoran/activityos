import { lookup } from 'node:dns/promises';
export const SUBSCRIPTION = 'a19bea86-aa82-4d2f-992f-d8b6f2f046c6';
export const PREFIX = 'activityos-uat-c405';
export const GROUP = 'rg-' + PREFIX;
export const DATABASE_HOST = 'pg-' + PREFIX + '.postgres.database.azure.com';
export const VAULT_HOST = 'kv-' + PREFIX + '.vault.azure.net';
export function assertUatDatabase(value, env = process.env) {
  const u = new URL(value);
  if (env.ACTIVITYOS_ENVIRONMENT !== 'uat' || !['postgres:','postgresql:'].includes(u.protocol) || u.hostname !== DATABASE_HOST || u.pathname !== '/activityos_pilot' || !['','5432'].includes(u.port) || u.searchParams.get('sslmode') !== 'require' || u.searchParams.get('sslaccept') !== 'strict') {
    throw new Error('Refusing database operation outside the exact private UAT database with strict TLS.');
  }
  return u;
}
export async function assertPrivateHost(host, subnet, resolver = lookup) {
  const addresses = await resolver(host, {all:true});
  if (!addresses.length || addresses.some(({address}) => !new RegExp('^10\\.' + (subnet === 1 ? '85' : '84') + '\\.' + subnet + '\\.(?:[0-9]|[12][0-9]|3[01])$').test(address))) throw new Error('Private DNS verification failed; no operation attempted.');
}
export function assertImage(image) {
  if (!/^cractivityosuatc405\.azurecr\.io\/activityos-(api|web)@sha256:[a-f0-9]{64}$/.test(image)) throw new Error('Use an immutable digest from the exact UAT registry.');
  return image;
}
export function connection(user, password) {
  return `postgresql://${encodeURIComponent(user)}:${encodeURIComponent(password)}@${DATABASE_HOST}:5432/activityos_pilot?schema=public&sslmode=require&sslaccept=strict&connection_limit=5`;
}
