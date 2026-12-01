import { PaymentsWorkspace } from '@/components/payments-workspace';
import { paymentTabs } from '@/lib/payment-tabs';

export default async function Page({searchParams}: {searchParams: Promise<{tab?: string; student?: string; status?: string; account?: string}>}) {
  const {tab, student, status, account} = await searchParams;
  return <PaymentsWorkspace tab={paymentTabs.find(item => item[0] === tab)?.[0] ?? 'overview'} student={student} status={status} account={account}/>;
}
