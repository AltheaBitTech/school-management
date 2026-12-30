import { BadRequestException, NotFoundException } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { TransportService } from './transport.service';

const describeIfDatabase = process.env.RUN_DB_TESTS === 'true' ? describe : describe.skip;

describeIfDatabase('Transport integration', () => {
  let prisma: PrismaClient;
  let service: TransportService;
  const orgIds: string[] = [];
  const actor = { userId: '', organizationId: '', sessionId: 's', email: 't@example.com' };
  const other = { userId: '', organizationId: '', sessionId: 's2', email: 'o@example.com' };
  let studentId: string;
  let routeA: string;
  let routeB: string;
  let stopsA: Array<{ id: string; name: string }>;
  let stopB: string;
  let assignmentId: string;

  beforeAll(async () => {
    prisma = new PrismaClient();
    const db = prisma as unknown as PrismaService;
    service = new TransportService(db, new AuditService(db));
    for (const [index, who] of [actor, other].entries()) {
      const org = await prisma.organization.create({
        data: { name: `Transport ${index}`, code: `transport-${index}-${Date.now()}` },
      });
      orgIds.push(org.id);
      const user = await prisma.user.create({ data: { organizationId: org.id, email: who.email } });
      who.userId = user.id;
      who.organizationId = org.id;
    }
    const organizationId = actor.organizationId;
    studentId = (
      await prisma.student.create({
        data: { organizationId, studentCode: 's1', firstName: 'Asha', lastName: 'Rao' },
      })
    ).id;
    routeA = (await service.createRoute(organizationId, { name: 'North', code: 'north' })).id;
    routeB = (await service.createRoute(organizationId, { name: 'South', code: 'south' })).id;
    stopsA = (await service.replaceStops(organizationId, routeA, [{ name: 'One' }, { name: 'Two' }, { name: 'Three' }]))!.stops;
    stopB = (await service.replaceStops(organizationId, routeB, [{ name: 'Four' }]))!.stops[0].id;
    assignmentId = (
      await service.createAssignment(organizationId, {
        studentId,
        routeId: routeA,
        stopId: stopsA[1].id,
        effectiveFrom: '2026-01-01',
      })
    ).id;
  });

  afterAll(async () => {
    const where = { organizationId: { in: orgIds } };
    await prisma.auditLog.deleteMany({ where });
    await prisma.studentTransportAssignment.deleteMany({ where });
    await prisma.transportStop.deleteMany({ where });
    await prisma.transportRoute.deleteMany({ where });
    await prisma.transportVehicle.deleteMany({ where });
    await prisma.student.deleteMany({ where });
    await prisma.user.deleteMany({ where });
    await prisma.organization.deleteMany({ where: { id: { in: orgIds } } });
    await prisma.$disconnect();
  });

  const pick = (stop: { id: string; name: string }) => ({ id: stop.id, name: stop.name });

  it('reorders and removes unused stops without touching assignments', async () => {
    const org = actor.organizationId;
    const swapped = await service.replaceStops(org, routeA, [pick(stopsA[2]), pick(stopsA[1]), pick(stopsA[0])]);
    expect(swapped!.stops.map((stop) => stop.name)).toEqual(['Three', 'Two', 'One']);
    const trimmed = await service.replaceStops(org, routeA, [pick(stopsA[1]), pick(stopsA[2])]);
    expect(trimmed!.stops.map((stop) => stop.sequence)).toEqual([1, 2]);
    const { data } = await service.listAssignments(org, { studentId });
    expect(data[0].stopId).toBe(stopsA[1].id);
  });

  it('refuses to remove a stop that students use', async () => {
    await expect(service.replaceStops(actor.organizationId, routeA, [pick(stopsA[2])])).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('rejects overlapping assignments', async () => {
    await expect(
      service.createAssignment(actor.organizationId, {
        studentId,
        routeId: routeB,
        stopId: stopB,
        effectiveFrom: '2026-02-01',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('hides assignments and stops from another organization', async () => {
    await expect(
      service.transferAssignment(other, assignmentId, { routeId: routeB, stopId: stopB, effectiveFrom: '2026-02-01' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.endAssignment(other, assignmentId, '2026-02-01')).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      service.moveStopStudents(other, stopsA[1].id, { stopId: stopsA[2].id, effectiveFrom: '2026-02-01' }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('moves riders off a stop, keeps history, and retires the stop', async () => {
    await expect(
      service.moveStopStudents(actor, stopsA[1].id, { stopId: stopsA[2].id, effectiveFrom: '2026-02-01' }),
    ).resolves.toEqual({ moved: 1 });
    const saved = await service.replaceStops(actor.organizationId, routeA, [pick(stopsA[2]), { name: 'Five' }]);
    expect(saved!.stops.map((stop) => stop.name)).toEqual(['Three', 'Five']);

    const { data } = await service.listAssignments(actor.organizationId, { studentId });
    expect(data).toHaveLength(2);
    expect(data[1]).toMatchObject({ stopName: 'Two', effectiveTo: '2026-01-31' });
    assignmentId = data[0].id;
  });

  it('transfers to another route and enforces vehicle capacity', async () => {
    const vehicle = await service.createVehicle(actor.organizationId, {
      registrationNumber: 'MH01AA0001',
      vehicleType: 'Bus',
      capacity: 1,
    });
    const moved = await service.transferAssignment(actor, assignmentId, {
      routeId: routeB,
      stopId: stopB,
      vehicleId: vehicle.id,
      effectiveFrom: '2026-03-01',
    });
    expect(moved).toMatchObject({ routeId: routeB, vehicleId: vehicle.id, effectiveTo: null });
    await expect(
      service.transferAssignment(actor, assignmentId, { routeId: routeB, stopId: stopB, effectiveFrom: '2026-03-05' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.endAssignment(actor, assignmentId, '2026-03-05')).rejects.toBeInstanceOf(BadRequestException);

    const second = await prisma.student.create({
      data: { organizationId: actor.organizationId, studentCode: 's2', firstName: 'Ravi', lastName: 'Rao' },
    });
    await expect(
      service.createAssignment(actor.organizationId, {
        studentId: second.id,
        routeId: routeB,
        stopId: stopB,
        vehicleId: vehicle.id,
        effectiveFrom: '2026-03-02',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    await service.endAssignment(actor, moved.id, '2026-04-01');
    expect(await prisma.auditLog.count({ where: { organizationId: actor.organizationId } })).toBe(3);
  });
});
