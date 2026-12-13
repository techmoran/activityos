import { VAULT_HOST, assertPrivateHost } from './guards.mjs';
async function token() {
  const url = new URL(process.env.IDENTITY_ENDPOINT ?? '');
  if (!['localhost','127.0.0.1','169.254.169.254'].includes(url.hostname) || !process.env.IDENTITY_HEADER || !process.env.AZURE_CLIENT_ID) throw new Error('Managed identity is unavailable.');
  url.searchParams.set('api-version','2019-08-01'); url.searchParams.set('resource','https://vault.azure.net'); url.searchParams.set('client_id',process.env.AZURE_CLIENT_ID);
  const r=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(10000),headers:{'X-IDENTITY-HEADER':process.env.IDENTITY_HEADER}});
  if (!r.ok) throw new Error('Managed identity authentication failed.');
  const data=await r.json(); if (!data.access_token) throw new Error('Managed identity returned no token.'); return data.access_token;
}
export async function secret(name, value) {
  if (!/^[a-z][a-z0-9-]+$/.test(name)) throw new Error('Invalid secret name.');
  await assertPrivateHost(VAULT_HOST,2);
  const r=await fetch(`https://${VAULT_HOST}/secrets/${name}?api-version=7.4`,{method:value===undefined?'GET':'PUT',redirect:'error',signal:AbortSignal.timeout(15000),headers:{Authorization:'Bearer '+await token(),'Content-Type':'application/json'},...(value===undefined?{}:{body:JSON.stringify({value,attributes:{enabled:true}})})});
  if (r.status===404 && value===undefined) return null;
  if (!r.ok) throw new Error('Private secret operation failed.');
  return (await r.json()).value;
}
