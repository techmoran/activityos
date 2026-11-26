function httpsPolicy(url?: string, version?: string) {
  if (!url || !version?.trim()) return null;
  try {
    const policy = new URL(url);
    if (policy.protocol !== 'https:' || policy.username || policy.password) return null;
    return { url: policy.href, version: version.trim() };
  } catch {
    return null;
  }
}

export function registrationPolicies() {
  const { ACTIVITYOS_TERMS_URL, ACTIVITYOS_TERMS_VERSION, ACTIVITYOS_PRIVACY_URL, ACTIVITYOS_PRIVACY_VERSION } = process.env;
  if ([ACTIVITYOS_TERMS_URL, ACTIVITYOS_TERMS_VERSION, ACTIVITYOS_PRIVACY_URL, ACTIVITYOS_PRIVACY_VERSION].some(Boolean)) {
    const terms = httpsPolicy(ACTIVITYOS_TERMS_URL, ACTIVITYOS_TERMS_VERSION);
    const privacy = httpsPolicy(ACTIVITYOS_PRIVACY_URL, ACTIVITYOS_PRIVACY_VERSION);
    return terms && privacy ? { terms, privacy } : null;
  }
  if (process.env.NODE_ENV !== 'development' || process.env.ACTIVITYOS_LOCAL_POLICIES !== 'true' ||
      process.env.WEB_ORIGIN !== 'http://localhost:3000') return null;
  return {
    terms: { url: 'http://localhost:3000/dev-policies/terms', version: 'local-terms-v1' },
    privacy: { url: 'http://localhost:3000/dev-policies/privacy', version: 'local-privacy-v1' }
  };
}
