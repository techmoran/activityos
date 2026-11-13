export type PolicyInstantResult = { timeZone: string; asOf: string } & (
  { kind: 'RESOLVED'; instant: string; ambiguous: boolean; resolution?: 'EARLIER' | 'LATER' } |
  { kind: 'NONEXISTENT' } | { kind: 'AMBIGUOUS'; earlier: string; later: string }
);
