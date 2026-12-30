import { PrismaService } from '../prisma/prisma.service';
import { AssetsService } from './assets.service';

describe('AssetsService.listAssignmentOptions', () => {
  const prisma = {
    department: { findMany: jest.fn() },
    staff: { findMany: jest.fn() },
    student: { findMany: jest.fn() },
  };
  const service = new AssetsService(prisma as unknown as PrismaService);

  beforeEach(() => {
    jest.clearAllMocks();
    for (const model of Object.values(prisma)) model.findMany.mockResolvedValue([]);
  });

  it('scopes every lookup to the organization and returns only identifying fields', async () => {
    await service.listAssignmentOptions('org-1', ['asset.view', 'asset.assign']);
    for (const model of Object.values(prisma)) {
      expect(model.findMany.mock.calls[0][0].where.organizationId).toBe('org-1');
    }
    const staffQuery = prisma.staff.findMany.mock.calls[0][0];
    expect(Object.keys(staffQuery.select).sort()).toEqual(['displayName', 'firstName', 'id', 'lastName']);
    expect(staffQuery.where.assignedAssets).toBeUndefined();
  });

  it('limits read-only viewers to current asset holders', async () => {
    await service.listAssignmentOptions('org-1', ['asset.view']);
    for (const model of [prisma.staff, prisma.student]) {
      expect(model.findMany.mock.calls[0][0].where.assignedAssets).toEqual({
        some: { organizationId: 'org-1' },
      });
    }
  });
});
