// Read-only subscription-specific capability gate. Recheck immediately before
// provisioning: generic regional product availability is not sufficient.
export function assertPostgresCapability(groups) {
  if (!Array.isArray(groups)) throw new Error('PostgreSQL capability response is invalid');
  const available = groups.some(group =>
    group.supportedFeatures?.some(f => f.name === 'OfferRestricted' && f.status === 'Disabled') &&
    group.supportedServerVersions?.some(v => v.name === '17' && v.status !== 'Disabled') &&
    group.supportedServerEditions?.some(e => e.name === 'Burstable' && e.status !== 'Disabled' &&
      e.supportedServerSkus?.some(s => s.name === 'Standard_B1ms' && s.status !== 'Disabled')));
  if (!available) throw new Error('Subscription cannot provision PostgreSQL17/B1ms in West US3; no resources changed');
}
