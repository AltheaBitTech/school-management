import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, StudentTransportAssignment } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { AUDIT_ACTIONS, AUDIT_ENTITY_TYPES } from '../audit/constants/audit.constants';
import { AuthenticatedUser } from '../auth/types/authenticated-user.types';
import { getLocalDateString } from '../dashboard/utils/dashboard-date.util';
import { PrismaService } from '../prisma/prisma.service';
import { getStudentDisplayName } from '../students/utils/student-display.util';
import { addDays, coversDate, rangesOverlap } from './utils/transport-dates.util';

const activeStops = { where: { active: true }, orderBy: { sequence: 'asc' } } satisfies Prisma.TransportRoute$stopsArgs;
const day = (value: Date) => value.toISOString().slice(0, 10);
const endDay = (value: Date | null) => (value ? day(value) : null);
const toDate = (value: string) => new Date(`${value}T00:00:00.000Z`);
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

interface TransferTarget {
  routeId: string;
  stopId: string;
  vehicleId?: string | null;
  effectiveFrom: string;
}

function assertDate(value: string) {
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(value) ? toDate(value) : null;
  if (!parsed || Number.isNaN(parsed.getTime()) || day(parsed) !== value) {
    throw new BadRequestException({ message: 'Enter a valid date.' });
  }
}

function snapshot(row: StudentTransportAssignment) {
  return {
    routeId: row.routeId,
    stopId: row.stopId,
    vehicleId: row.vehicleId,
    effectiveFrom: day(row.effectiveFrom),
    effectiveTo: endDay(row.effectiveTo),
  };
}

const assignmentInclude = {
  student: true,
  route: true,
  stop: true,
  vehicle: { include: { driver: true } },
} satisfies Prisma.StudentTransportAssignmentInclude;

@Injectable()
export class TransportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  async listRoutes(organizationId: string) {
    const today = toDate(await this.today(organizationId));
    const [data, counts] = await Promise.all([
      this.prisma.transportRoute.findMany({
        where: { organizationId },
        include: { stops: activeStops },
        orderBy: { name: 'asc' },
      }),
      this.prisma.studentTransportAssignment.groupBy({
        by: ['routeId'],
        where: {
          organizationId,
          effectiveFrom: { lte: today },
          OR: [{ effectiveTo: null }, { effectiveTo: { gte: today } }],
        },
        _count: { _all: true },
      }),
    ]);
    const countByRoute = new Map(counts.map((row) => [row.routeId, row._count._all]));
    return {
      data: data.map((route) => ({
        ...route,
        assignedStudentCount: countByRoute.get(route.id) ?? 0,
      })),
    };
  }

  async listUnassignedStudents(organizationId: string) {
    const today = toDate(await this.today(organizationId));
    const assigned = await this.prisma.studentTransportAssignment.findMany({
      where: {
        organizationId,
        effectiveFrom: { lte: today },
        OR: [{ effectiveTo: null }, { effectiveTo: { gte: today } }],
      },
      select: { studentId: true },
      distinct: ['studentId'],
    });
    const students = await this.prisma.student.findMany({
      where: {
        organizationId,
        status: 'ACTIVE',
        ...(assigned.length > 0 ? { id: { notIn: assigned.map((row) => row.studentId) } } : {}),
      },
      select: {
        id: true,
        studentCode: true,
        firstName: true,
        lastName: true,
        displayName: true,
      },
      orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
      take: 200,
    });
    return {
      data: students.map((student) => ({
        id: student.id,
        studentCode: student.studentCode,
        name: getStudentDisplayName(student),
      })),
    };
  }

  async createRoute(organizationId: string, input: { name: string; code: string }) {
    try {
      const data = await this.prisma.transportRoute.create({
        data: {
          organizationId,
          name: input.name.trim(),
          code: input.code.trim().toLowerCase(),
        },
        include: { stops: true },
      });
      return data;
    } catch (error) {
      this.rethrowUnique(error, 'A route with this code already exists.');
    }
  }

  async updateRoute(organizationId: string, routeId: string, input: { name?: string; active?: boolean }) {
    await this.requireRoute(organizationId, routeId);
    return this.prisma.transportRoute.update({
      where: { id: routeId },
      data: {
        ...(input.name !== undefined ? { name: input.name.trim() } : {}),
        ...(input.active !== undefined ? { active: input.active } : {}),
      },
      include: { stops: activeStops },
    });
  }

  async replaceStops(
    organizationId: string,
    routeId: string,
    stops: Array<{ id?: string; name: string; address?: string; pickupTime?: string; dropTime?: string }>,
  ) {
    await this.requireRoute(organizationId, routeId);
    const seen = new Set<string>();
    for (const stop of stops) {
      if ((stop.pickupTime && !TIME_PATTERN.test(stop.pickupTime)) || (stop.dropTime && !TIME_PATTERN.test(stop.dropTime))) {
        throw new BadRequestException({ message: 'Pickup and drop-off times must use HH:mm.' });
      }
      const key = stop.name.trim().toLowerCase();
      if (seen.has(key)) {
        throw new BadRequestException({ message: 'Each stop on a route needs a distinct name.' });
      }
      seen.add(key);
    }
    const today = toDate(await this.today(organizationId));

    await this.prisma.$transaction(async (tx) => {
      const existing = await tx.transportStop.findMany({ where: { organizationId, routeId } });
      const existingById = new Map(existing.filter((stop) => stop.active).map((stop) => [stop.id, stop]));
      const keptIds = new Set<string>();
      for (const stop of stops) {
        if (!stop.id) continue;
        if (!existingById.has(stop.id) || keptIds.has(stop.id)) {
          throw new BadRequestException({ message: 'One of the stops does not belong to this route.' });
        }
        keptIds.add(stop.id);
      }

      const removed = [...existingById.values()].filter((stop) => !keptIds.has(stop.id));
      const usedBy = removed.length
        ? await tx.studentTransportAssignment.findMany({
            where: { organizationId, stopId: { in: removed.map((stop) => stop.id) } },
            select: { stopId: true, effectiveTo: true },
          })
        : [];
      const inUse = usedBy.find((row) => row.effectiveTo === null || row.effectiveTo >= today);
      if (inUse) {
        throw new BadRequestException({
          message: `Students are still assigned to ${existingById.get(inUse.stopId)?.name}. Move them to another stop before removing it.`,
        });
      }

      const withHistory = new Set(usedBy.map((row) => row.stopId));
      const deletable = removed.filter((stop) => !withHistory.has(stop.id)).map((stop) => stop.id);
      if (deletable.length > 0) {
        await tx.transportStop.deleteMany({ where: { id: { in: deletable }, organizationId, routeId } });
      }
      if (withHistory.size > 0) {
        await tx.transportStop.updateMany({
          where: { id: { in: [...withHistory] }, organizationId, routeId },
          data: { active: false },
        });
      }

      // Park every row above the final range so renumbering cannot hit the unique (route, sequence) index.
      const offset = Math.max(0, ...existing.map((stop) => stop.sequence)) + stops.length + 1;
      await tx.transportStop.updateMany({
        where: { organizationId, routeId },
        data: { sequence: { increment: offset } },
      });

      for (const [index, stop] of stops.entries()) {
        const data = {
          name: stop.name.trim(),
          sequence: index + 1,
          address: stop.address?.trim() || null,
          pickupTime: stop.pickupTime || null,
          dropTime: stop.dropTime || null,
        };
        if (stop.id) {
          await tx.transportStop.update({ where: { id: stop.id }, data });
        } else {
          await tx.transportStop.create({ data: { organizationId, routeId, ...data } });
        }
      }

      const retired = existing.filter((stop) => !stop.active || withHistory.has(stop.id));
      for (const [index, stop] of retired.entries()) {
        await tx.transportStop.update({ where: { id: stop.id }, data: { sequence: stops.length + index + 1 } });
      }
    });

    return this.prisma.transportRoute.findFirst({
      where: { id: routeId, organizationId },
      include: { stops: activeStops },
    });
  }

  async listVehicles(organizationId: string) {
    const data = await this.prisma.transportVehicle.findMany({
      where: { organizationId },
      include: { driver: true },
      orderBy: { registrationNumber: 'asc' },
    });
    return { data };
  }

  async createVehicle(
    organizationId: string,
    input: { registrationNumber: string; vehicleType: string; capacity: number; driverStaffId?: string },
  ) {
    if (input.capacity < 1) {
      throw new BadRequestException({ message: 'Capacity must be at least 1.' });
    }
    if (input.driverStaffId) {
      await this.requireStaff(organizationId, input.driverStaffId);
    }
    try {
      return await this.prisma.transportVehicle.create({
        data: {
          organizationId,
          registrationNumber: input.registrationNumber.trim().toUpperCase(),
          vehicleType: input.vehicleType.trim(),
          capacity: input.capacity,
          driverStaffId: input.driverStaffId || null,
        },
        include: { driver: true },
      });
    } catch (error) {
      this.rethrowUnique(error, 'A vehicle with this registration already exists.');
    }
  }

  async updateVehicle(
    organizationId: string,
    vehicleId: string,
    input: { vehicleType?: string; capacity?: number; driverStaffId?: string | null; active?: boolean },
  ) {
    await this.requireVehicle(organizationId, vehicleId);
    if (input.capacity !== undefined && input.capacity < 1) {
      throw new BadRequestException({ message: 'Capacity must be at least 1.' });
    }
    if (input.driverStaffId) {
      await this.requireStaff(organizationId, input.driverStaffId);
    }
    return this.prisma.transportVehicle.update({
      where: { id: vehicleId },
      data: {
        ...(input.vehicleType !== undefined ? { vehicleType: input.vehicleType.trim() } : {}),
        ...(input.capacity !== undefined ? { capacity: input.capacity } : {}),
        ...(input.driverStaffId !== undefined ? { driverStaffId: input.driverStaffId } : {}),
        ...(input.active !== undefined ? { active: input.active } : {}),
      },
      include: { driver: true },
    });
  }

  async listAssignments(organizationId: string, filters: { studentId?: string; routeId?: string }) {
    const data = await this.prisma.studentTransportAssignment.findMany({
      where: {
        organizationId,
        ...(filters.studentId ? { studentId: filters.studentId } : {}),
        ...(filters.routeId ? { routeId: filters.routeId } : {}),
      },
      include: assignmentInclude,
      orderBy: [{ effectiveFrom: 'desc' }, { createdAt: 'desc' }],
    });
    return { data: data.map((row) => this.toAssignment(row)) };
  }

  async createAssignment(
    organizationId: string,
    input: { studentId: string; routeId: string; stopId: string; vehicleId?: string; effectiveFrom: string; effectiveTo?: string },
  ) {
    await this.assertAssignmentShape(organizationId, input);
    const created = await this.prisma.$transaction(async (tx) => {
      await this.lockStudent(tx, organizationId, input.studentId);
      await this.assertNoOverlap(tx, organizationId, input.studentId, input.effectiveFrom, input.effectiveTo ?? null);
      if (input.vehicleId) {
        await this.assertCapacity(tx, organizationId, input.vehicleId, input.effectiveFrom);
      }
      return tx.studentTransportAssignment.create({
        data: {
          organizationId,
          studentId: input.studentId,
          routeId: input.routeId,
          stopId: input.stopId,
          vehicleId: input.vehicleId || null,
          effectiveFrom: toDate(input.effectiveFrom),
          effectiveTo: input.effectiveTo ? toDate(input.effectiveTo) : null,
        },
        include: assignmentInclude,
      });
    });
    return this.toAssignment(created);
  }

  async endAssignment(actor: AuthenticatedUser, assignmentId: string, effectiveTo: string) {
    assertDate(effectiveTo);
    const { organizationId } = actor;
    const updated = await this.prisma.$transaction(async (tx) => {
      const existing = await this.lockAssignment(tx, organizationId, assignmentId);
      const from = day(existing.effectiveFrom);
      if (effectiveTo < from) {
        throw new BadRequestException({ message: 'End date must be on or after the start date.' });
      }
      await this.assertNoOverlap(tx, organizationId, existing.studentId, from, effectiveTo, existing.id);
      const row = await tx.studentTransportAssignment.update({
        where: { id: existing.id },
        data: { effectiveTo: toDate(effectiveTo) },
        include: assignmentInclude,
      });
      await this.auditService.record(
        {
          organizationId,
          actorUserId: actor.userId,
          action: AUDIT_ACTIONS.TRANSPORT_ASSIGNMENT_ENDED,
          entityType: AUDIT_ENTITY_TYPES.TRANSPORT_ASSIGNMENT,
          entityId: existing.id,
          before: snapshot(existing),
          after: snapshot(row),
        },
        tx,
      );
      return row;
    });
    return this.toAssignment(updated);
  }

  /** Closes the current assignment the day before and opens a new one, keeping history. */
  async transferAssignment(actor: AuthenticatedUser, assignmentId: string, target: TransferTarget) {
    assertDate(target.effectiveFrom);
    await this.assertTarget(actor.organizationId, target);
    const moved = await this.prisma.$transaction(async (tx) => {
      const existing = await this.lockAssignment(tx, actor.organizationId, assignmentId);
      if (
        existing.stopId === target.stopId &&
        (existing.vehicleId ?? null) === (target.vehicleId || null)
      ) {
        throw new BadRequestException({ message: 'Choose a different stop, route or vehicle.' });
      }
      return this.moveAssignment(tx, actor, existing, target);
    });
    return this.toAssignment(moved);
  }

  /** Moves every current and upcoming rider of one stop to another stop on the same route. */
  async moveStopStudents(
    actor: AuthenticatedUser,
    fromStopId: string,
    input: { stopId: string; effectiveFrom: string },
  ) {
    assertDate(input.effectiveFrom);
    const { organizationId } = actor;
    if (fromStopId === input.stopId) {
      throw new BadRequestException({ message: 'Choose a different stop.' });
    }
    const source = await this.prisma.transportStop.findFirst({ where: { id: fromStopId, organizationId } });
    if (!source) {
      throw new NotFoundException({ message: 'Stop not found' });
    }
    await this.assertTarget(organizationId, { routeId: source.routeId, stopId: input.stopId });

    const moved = await this.prisma.$transaction(
      async (tx) => {
        const rows = await tx.studentTransportAssignment.findMany({
          where: {
            organizationId,
            stopId: fromStopId,
            OR: [{ effectiveTo: null }, { effectiveTo: { gte: toDate(input.effectiveFrom) } }],
          },
          orderBy: { studentId: 'asc' },
        });
        for (const row of rows) {
          const existing = await this.lockAssignment(tx, organizationId, row.id);
          if (existing.stopId !== fromStopId) continue;
          const start = day(existing.effectiveFrom);
          await this.moveAssignment(tx, actor, existing, {
            routeId: source.routeId,
            stopId: input.stopId,
            vehicleId: existing.vehicleId,
            effectiveFrom: start > input.effectiveFrom ? start : input.effectiveFrom,
          });
        }
        return rows.length;
      },
      { maxWait: 10_000, timeout: 60_000 },
    );
    return { moved };
  }

  private async moveAssignment(
    tx: Prisma.TransactionClient,
    actor: AuthenticatedUser,
    existing: StudentTransportAssignment,
    target: TransferTarget,
  ) {
    const { organizationId } = actor;
    const from = day(existing.effectiveFrom);
    const to = endDay(existing.effectiveTo);
    if (target.effectiveFrom < from || (to !== null && target.effectiveFrom > to)) {
      throw new BadRequestException({
        message: 'The change date must fall within the current assignment period.',
      });
    }
    const vehicleId = target.vehicleId || null;
    if (vehicleId && vehicleId !== existing.vehicleId) {
      await this.assertCapacity(tx, organizationId, vehicleId, target.effectiveFrom);
    }

    const next = { routeId: target.routeId, stopId: target.stopId, vehicleId };
    let row;
    if (target.effectiveFrom === from) {
      // Same-day correction: there is no earlier period to keep. The audit entry holds the old values.
      row = await tx.studentTransportAssignment.update({
        where: { id: existing.id },
        data: next,
        include: assignmentInclude,
      });
    } else {
      await tx.studentTransportAssignment.update({
        where: { id: existing.id },
        data: { effectiveTo: toDate(addDays(target.effectiveFrom, -1)) },
      });
      row = await tx.studentTransportAssignment.create({
        data: {
          ...next,
          organizationId,
          studentId: existing.studentId,
          effectiveFrom: toDate(target.effectiveFrom),
          effectiveTo: existing.effectiveTo,
        },
        include: assignmentInclude,
      });
    }
    await this.auditService.record(
      {
        organizationId,
        actorUserId: actor.userId,
        action: AUDIT_ACTIONS.TRANSPORT_ASSIGNMENT_TRANSFERRED,
        entityType: AUDIT_ENTITY_TYPES.TRANSPORT_ASSIGNMENT,
        entityId: row.id,
        before: snapshot(existing),
        after: snapshot(row),
        metadata: { previousAssignmentId: existing.id, studentId: existing.studentId },
      },
      tx,
    );
    return row;
  }

  /** Serializes assignment changes per student so two requests cannot both pass the overlap check. */
  private async lockStudent(tx: Prisma.TransactionClient, organizationId: string, studentId: string) {
    await tx.$queryRaw`SELECT id FROM "Student" WHERE id = ${studentId}::uuid AND "organizationId" = ${organizationId}::uuid FOR UPDATE`;
  }

  private async lockAssignment(tx: Prisma.TransactionClient, organizationId: string, assignmentId: string) {
    const found = await tx.studentTransportAssignment.findFirst({
      where: { id: assignmentId, organizationId },
      select: { studentId: true },
    });
    if (!found) {
      throw new NotFoundException({ message: 'Transport assignment not found' });
    }
    await this.lockStudent(tx, organizationId, found.studentId);
    return tx.studentTransportAssignment.findFirstOrThrow({ where: { id: assignmentId, organizationId } });
  }

  async currentForStudent(organizationId: string, studentId: string) {
    const today = await this.today(organizationId);
    const rows = await this.prisma.studentTransportAssignment.findMany({
      where: { organizationId, studentId },
      include: assignmentInclude,
      orderBy: { effectiveFrom: 'desc' },
    });
    const current = rows.find((row) =>
      coversDate(row.effectiveFrom.toISOString().slice(0, 10), row.effectiveTo?.toISOString().slice(0, 10) ?? null, today),
    );
    return { data: current ? this.toPublicAssignment(current) : null };
  }

  async assertParentCanView(organizationId: string, parentUserId: string, studentId: string) {
    const link = await this.prisma.parentStudentLink.findFirst({
      where: { organizationId, parentUserId, studentId },
    });
    if (!link) {
      throw new NotFoundException({ message: 'Student not found' });
    }
  }

  async reportRows(organizationId: string) {
    const today = await this.today(organizationId);
    const rows = await this.prisma.studentTransportAssignment.findMany({
      where: { organizationId },
      include: assignmentInclude,
    });
    return rows
      .filter((row) =>
        coversDate(row.effectiveFrom.toISOString().slice(0, 10), row.effectiveTo?.toISOString().slice(0, 10) ?? null, today),
      )
      .map((row) => [
        row.student.studentCode,
        getStudentDisplayName(row.student),
        row.student.studentClass ?? row.student.className ?? '',
        row.route.name,
        row.stop.name,
        row.vehicle?.registrationNumber ?? '',
      ]);
  }

  private toAssignment(row: Prisma.StudentTransportAssignmentGetPayload<{ include: typeof assignmentInclude }>) {
    return {
      id: row.id,
      studentId: row.studentId,
      studentName: getStudentDisplayName(row.student),
      studentCode: row.student.studentCode,
      routeId: row.routeId,
      routeName: row.route.name,
      stopId: row.stopId,
      stopName: row.stop.name,
      vehicleId: row.vehicleId,
      vehicleRegistration: row.vehicle?.registrationNumber ?? null,
      driverName: row.vehicle?.driver
        ? row.vehicle.driver.displayName?.trim() || `${row.vehicle.driver.firstName} ${row.vehicle.driver.lastName}`
        : null,
      effectiveFrom: row.effectiveFrom.toISOString().slice(0, 10),
      effectiveTo: row.effectiveTo?.toISOString().slice(0, 10) ?? null,
    };
  }

  private toPublicAssignment(row: Prisma.StudentTransportAssignmentGetPayload<{ include: typeof assignmentInclude }>) {
    const full = this.toAssignment(row);
    return {
      routeName: full.routeName,
      stopName: full.stopName,
      pickupTime: row.stop.pickupTime,
      dropTime: row.stop.dropTime,
      vehicleRegistration: full.vehicleRegistration,
      driverName: full.driverName,
    };
  }

  private async assertAssignmentShape(
    organizationId: string,
    input: { studentId: string; routeId: string; stopId: string; vehicleId?: string; effectiveFrom: string; effectiveTo?: string },
  ) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.effectiveFrom) || (input.effectiveTo && !/^\d{4}-\d{2}-\d{2}$/.test(input.effectiveTo))) {
      throw new BadRequestException({ message: 'Dates must use YYYY-MM-DD.' });
    }
    if (input.effectiveTo && input.effectiveTo < input.effectiveFrom) {
      throw new BadRequestException({ message: 'End date must be on or after the start date.' });
    }
    const student = await this.prisma.student.findFirst({ where: { id: input.studentId, organizationId } });
    if (!student) {
      throw new NotFoundException({ message: 'Student not found' });
    }
    assertDate(input.effectiveFrom);
    if (input.effectiveTo) assertDate(input.effectiveTo);
    await this.assertTarget(organizationId, input);
  }

  private async assertTarget(organizationId: string, input: { routeId: string; stopId: string; vehicleId?: string | null }) {
    const stop = await this.prisma.transportStop.findFirst({
      where: { id: input.stopId, organizationId },
      include: { route: { select: { active: true } } },
    });
    if (!stop || stop.routeId !== input.routeId || !stop.active) {
      throw new BadRequestException({ message: 'Choose a stop on the selected route.' });
    }
    if (!stop.route.active) {
      throw new BadRequestException({ message: 'That route is inactive.' });
    }
    if (input.vehicleId) {
      const vehicle = await this.requireVehicle(organizationId, input.vehicleId);
      if (!vehicle.active) {
        throw new BadRequestException({ message: 'That vehicle is inactive.' });
      }
    }
  }

  private async assertNoOverlap(
    tx: Prisma.TransactionClient,
    organizationId: string,
    studentId: string,
    from: string,
    to: string | null,
    ignoreId?: string,
  ) {
    const existing = await tx.studentTransportAssignment.findMany({
      where: { organizationId, studentId, ...(ignoreId ? { id: { not: ignoreId } } : {}) },
    });
    const clash = existing.some((row) => rangesOverlap(from, to, day(row.effectiveFrom), endDay(row.effectiveTo)));
    if (clash) {
      throw new BadRequestException({
        message: 'This student already has transport covering those dates. Use Change on their current assignment to move them.',
      });
    }
  }

  private async assertCapacity(tx: Prisma.TransactionClient, organizationId: string, vehicleId: string, onDay: string) {
    await tx.$queryRaw`SELECT id FROM "TransportVehicle" WHERE id = ${vehicleId}::uuid AND "organizationId" = ${organizationId}::uuid FOR UPDATE`;
    const vehicle = await tx.transportVehicle.findFirstOrThrow({ where: { id: vehicleId, organizationId } });
    const active = await tx.studentTransportAssignment.count({
      where: {
        organizationId,
        vehicleId,
        effectiveFrom: { lte: toDate(onDay) },
        OR: [{ effectiveTo: null }, { effectiveTo: { gte: toDate(onDay) } }],
      },
    });
    if (active >= vehicle.capacity) {
      throw new BadRequestException({ message: 'That vehicle is already at capacity for this date.' });
    }
  }

  private async today(organizationId: string) {
    const settings = await this.prisma.organizationSettings.findUnique({
      where: { organizationId },
      select: { timezone: true },
    });
    return getLocalDateString(settings?.timezone ?? 'UTC');
  }

  private async requireRoute(organizationId: string, routeId: string) {
    const route = await this.prisma.transportRoute.findFirst({ where: { id: routeId, organizationId } });
    if (!route) throw new NotFoundException({ message: 'Route not found' });
    return route;
  }

  private async requireVehicle(organizationId: string, vehicleId: string) {
    const vehicle = await this.prisma.transportVehicle.findFirst({ where: { id: vehicleId, organizationId } });
    if (!vehicle) throw new NotFoundException({ message: 'Vehicle not found' });
    return vehicle;
  }

  private async requireStaff(organizationId: string, staffId: string) {
    const staff = await this.prisma.staff.findFirst({ where: { id: staffId, organizationId } });
    if (!staff) throw new BadRequestException({ message: 'Driver must be a staff member in this institution.' });
  }

  private rethrowUnique(error: unknown, message: string): never {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw new BadRequestException({ message });
    }
    throw error;
  }
}
