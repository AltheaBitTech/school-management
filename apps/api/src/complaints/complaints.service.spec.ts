import { BadRequestException, NotFoundException } from '@nestjs/common';
import { FilesService } from '../files/files.service';
import { PrismaService } from '../prisma/prisma.service';
import { ComplaintNotificationService } from './complaint-notification.service';
import { ComplaintsService } from './complaints.service';

describe('ComplaintsService assignment eligibility', () => {
  const actor = { userId: 'admin', organizationId: 'org-1', sessionId: 's', email: 'a@example.com' };
  let prisma: {
    staff: { findFirst: jest.Mock; findMany: jest.Mock };
    user: { findFirst: jest.Mock };
    $transaction: jest.Mock;
  };
  let service: ComplaintsService;

  beforeEach(() => {
    prisma = {
      staff: { findFirst: jest.fn(), findMany: jest.fn() },
      user: { findFirst: jest.fn() },
      $transaction: jest.fn(),
    };
    service = new ComplaintsService(
      prisma as unknown as PrismaService,
      {} as ComplaintNotificationService,
      {} as FilesService,
    );
  });

  const assign = () => service.assign('org-1', 'c-1', actor, { assignedToStaffId: 'staff-1' });

  it('rejects staff without a login', async () => {
    prisma.staff.findFirst.mockResolvedValue({ id: 'staff-1', userId: null, employmentStatus: 'ACTIVE' });
    await expect(assign()).rejects.toMatchObject({ response: { code: 'STAFF_NOT_ELIGIBLE' } });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('rejects staff whose roles cannot update complaints', async () => {
    prisma.staff.findFirst.mockResolvedValue({ id: 'staff-1', userId: 'u-1', employmentStatus: 'ACTIVE' });
    prisma.user.findFirst.mockResolvedValue(null);
    await expect(assign()).rejects.toMatchObject({ response: { code: 'STAFF_NOT_ELIGIBLE' } });
    expect(prisma.user.findFirst.mock.calls[0][0].where).toMatchObject({
      id: 'u-1',
      organizationId: 'org-1',
      status: 'ACTIVE',
    });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('rejects staff from another organization', async () => {
    prisma.staff.findFirst.mockResolvedValue(null);
    await expect(assign()).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.staff.findFirst.mock.calls[0][0].where).toEqual({ id: 'staff-1', organizationId: 'org-1' });
  });

  it('lists handlers before supervisors and stays inside the organization', async () => {
    const member = (id: string, role: string, supervises: boolean) => ({
      id,
      designation: null,
      department: { name: 'Facilities' },
      user: { userRoles: [{ role: { name: role, rolePermissions: supervises ? [{ id: 'rp' }] : [] } }] },
    });
    prisma.staff.findMany.mockResolvedValue([
      member('admin', 'School Admin', true),
      member('tech', 'Maintenance Staff', false),
    ]);
    const result = await service.listAssignees('org-1');
    expect(result.map((item) => item.id)).toEqual(['tech', 'admin']);
    expect(result[0]).toMatchObject({ roleName: 'Maintenance Staff', departmentName: 'Facilities' });
    expect(result[0]).not.toHaveProperty('user');
    expect(prisma.staff.findMany.mock.calls[0][0].where).toMatchObject({
      organizationId: 'org-1',
      employmentStatus: 'ACTIVE',
    });
  });
});

describe('ComplaintsService.downloadAttachment', () => {
  const organizationId = 'org-1';
  const complaintId = 'complaint-1';
  const fileId = 'file-1';

  const filesService = {
    download: jest.fn(),
  } as unknown as FilesService;

  const complaintNotificationService = {
    notifyAssigned: jest.fn(),
    notifyStatusChanged: jest.fn(),
  } as unknown as ComplaintNotificationService;

  let prisma: {
    complaint: { findFirst: jest.Mock };
    complaintAttachment: { findFirst: jest.Mock };
  };

  let service: ComplaintsService;

  beforeEach(() => {
    jest.clearAllMocks();
    prisma = {
      complaint: { findFirst: jest.fn() },
      complaintAttachment: { findFirst: jest.fn() },
    };
    service = new ComplaintsService(
      prisma as unknown as PrismaService,
      complaintNotificationService,
      filesService,
    );
  });

  it('downloads when complaint is in scope and file is linked', async () => {
    prisma.complaint.findFirst.mockResolvedValue({
      id: complaintId,
      createdByUserId: 'user-1',
      assignedToStaffId: 'staff-1',
    });
    prisma.complaintAttachment.findFirst.mockResolvedValue({ id: 'link-1' });
    (filesService.download as jest.Mock).mockResolvedValue({
      file: { mimeType: 'image/jpeg', originalName: 'proof.jpg', size: 10 },
      buffer: Buffer.from('jpeg'),
    });

    const result = await service.downloadAttachment(organizationId, complaintId, fileId, {
      mode: 'assignee',
      staffId: 'staff-1',
    });

    expect(result.buffer).toEqual(Buffer.from('jpeg'));
    expect(filesService.download).toHaveBeenCalledWith(organizationId, fileId);
  });

  it('returns not found when assignee scope does not match the complaint', async () => {
    prisma.complaint.findFirst.mockResolvedValue({
      id: complaintId,
      createdByUserId: 'user-1',
      assignedToStaffId: 'staff-2',
    });

    await expect(
      service.downloadAttachment(organizationId, complaintId, fileId, {
        mode: 'assignee',
        staffId: 'staff-1',
      }),
    ).rejects.toBeInstanceOf(NotFoundException);

    expect(filesService.download).not.toHaveBeenCalled();
  });

  it('returns not found when file is not linked to the complaint', async () => {
    prisma.complaint.findFirst.mockResolvedValue({
      id: complaintId,
      createdByUserId: 'user-1',
      assignedToStaffId: 'staff-1',
    });
    prisma.complaintAttachment.findFirst.mockResolvedValue(null);

    await expect(
      service.downloadAttachment(organizationId, complaintId, fileId, { mode: 'organization' }),
    ).rejects.toBeInstanceOf(NotFoundException);

    expect(filesService.download).not.toHaveBeenCalled();
  });
});
