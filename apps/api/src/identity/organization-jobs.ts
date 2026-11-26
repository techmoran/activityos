import { PrismaService } from '../prisma/prisma.service';
import { requestIdentity } from './request-context';

/** System jobs get an explicit scope for each organization, separate from user authorization. */
export async function forEachOrganization(
  prisma: PrismaService,
  run: (organizationId: string) => Promise<void>,
  reportFailure: (organizationId: string, error: unknown) => void
) {
  let cursor: string | undefined;
  while (true) {
    const organizations: Array<{ id: string }> = await prisma.organization.findMany({
      where: { id: { gt: cursor } }, select: { id: true }, orderBy: { id: 'asc' }, take: 100
    });
    for (const { id } of organizations) {
      try { await requestIdentity.run({ organizationId: id }, () => run(id)); }
      catch (error) { reportFailure(id, error); }
    }
    if (organizations.length < 100) return;
    cursor = organizations[organizations.length - 1].id;
  }
}
