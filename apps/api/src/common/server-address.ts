/** Local development stays loopback-only; hosted services supply API_HOST and PORT. */
export function serverAddress(env: NodeJS.ProcessEnv = process.env) {
  const host = env.API_HOST || '127.0.0.1';
  const value = env.PORT ?? env.API_PORT ?? '4000';
  if (!/^\d+$/.test(value) || Number(value) < 1 || Number(value) > 65535) {
    throw new Error('Configure a valid API port from 1 to 65535.');
  }
  return { host, port: Number(value) };
}
