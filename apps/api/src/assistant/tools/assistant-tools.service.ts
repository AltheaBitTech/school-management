import { Injectable } from '@nestjs/common';
import { ComplaintStatus, EventStatus, EventType, LeaveRequestStatus, VisitorStatus } from '@prisma/client';
import { FeatureFlagsService } from '../../common/features/feature-flags.service';
import { ComplaintsService } from '../../complaints/complaints.service';
import { ListEventsQueryDto } from '../../events/dto/list-events-query.dto';
import { EventsService } from '../../events/events.service';
import { ListComplaintsQueryDto } from '../../complaints/dto/list-complaints-query.dto';
import { ListLeaveRequestsQueryDto } from '../../leave/dto/leave-request.dto';
import { LeaveRequestsService } from '../../leave/leave-requests.service';
import { ListNoticesQueryDto } from '../../notices/dto/list-notices-query.dto';
import { NoticesService } from '../../notices/notices.service';
import { ParentSelfService } from '../../parent-self/parent-self.service';
import { StaffSelfAttendanceQueryDto } from '../../staff-self/dto/staff-self-attendance-query.dto';
import { StaffSelfService } from '../../staff-self/staff-self.service';
import { StudentSelfService } from '../../student-self/student-self.service';
import { ListVisitorsQueryDto } from '../../visitors/dto/list-visitors-query.dto';
import { VisitorsService } from '../../visitors/visitors.service';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';
import { ASSISTANT_LIMITS, ASSISTANT_PERMISSIONS } from '../constants/assistant.constants';
import { KnowledgeRetrievalService, toSourceRef } from '../knowledge/knowledge-retrieval.service';
import {
  AssistantToolContext,
  AssistantToolDefinition,
  AssistantToolResult,
  ToolInputError,
  ToolPermissionError,
} from './assistant-tool.types';
import { asObject, PAGE_PROPERTY, readDate, readEnum, readPage, readString } from './tool-input.util';
import { toModelJson } from './sanitize.util';

function page(pageNumber: number, pageSize: number = ASSISTANT_LIMITS.toolPageSize) {
  return Object.assign(new PaginationQueryDto(), { page: pageNumber, pageSize });
}

function noInput(raw: unknown): Record<string, never> {
  asObject(raw ?? {}, []);
  return {};
}

function escapeXml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/**
 * The assistant's read-only tools. Each tool:
 * - declares the permissions it needs; the model is only offered tools the active role allows;
 * - re-checks those permissions before running (defense in depth);
 * - calls an existing domain service, so tenancy and self-scoping stay where they already live;
 * - returns sanitized JSON without internal IDs.
 */
@Injectable()
export class AssistantToolsService {
  private readonly tools: AssistantToolDefinition<unknown>[];

  constructor(
    private readonly retrieval: KnowledgeRetrievalService,
    private readonly staffSelf: StaffSelfService,
    private readonly studentSelf: StudentSelfService,
    private readonly parentSelf: ParentSelfService,
    private readonly leaveRequests: LeaveRequestsService,
    private readonly complaints: ComplaintsService,
    private readonly notices: NoticesService,
    private readonly visitors: VisitorsService,
    private readonly featureFlags: FeatureFlagsService,
    private readonly events: EventsService,
  ) {
    this.tools = this.buildTools().sort((a, b) => a.name.localeCompare(b.name));
  }

  /** Tools the given permission set may use, in a stable order (keeps the prompt cache warm). */
  getToolsFor(permissions: string[]): AssistantToolDefinition<unknown>[] {
    return this.tools.filter((tool) => this.isAllowed(tool, permissions));
  }

  findTool(name: string): AssistantToolDefinition<unknown> | undefined {
    return this.tools.find((tool) => tool.name === name);
  }

  async execute(name: string, rawInput: unknown, context: AssistantToolContext): Promise<AssistantToolResult> {
    const tool = this.findTool(name);
    if (!tool || !this.isAllowed(tool, context.permissions)) {
      throw new ToolPermissionError(`Tool ${name} is not available for the current role`);
    }
    const input = tool.parseInput(rawInput);
    return tool.run(context, input);
  }

  private isAllowed(tool: AssistantToolDefinition<unknown>, permissions: string[]): boolean {
    return (
      tool.requiredPermissions.every((permission) => permissions.includes(permission)) &&
      (tool.isEnabled?.() ?? true)
    );
  }

  private buildTools(): AssistantToolDefinition<unknown>[] {
    const searchKnowledge: AssistantToolDefinition<{ query: string }> = {
      name: 'search_knowledge',
      description:
        'Search the organization\'s published notices, policy and handbook documents, and the CampusOps product help. ' +
        'Call this for any question about rules, policies, procedures, announcements, dates in circulars, or how to do something in the app. ' +
        'Results only include what the user is allowed to read.',
      statusLabel: 'Searching notices and documents',
      inputSchema: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'A focused search query in natural language.' },
        },
        required: ['query'],
        additionalProperties: false,
      },
      requiredPermissions: [ASSISTANT_PERMISSIONS.USE],
      parseInput: (raw) => ({ query: readString(asObject(raw, ['query']), 'query', { required: true, maxLength: 500 })! }),
      run: async (context, input) => {
        const chunks = await this.retrieval.search(context, input.query);
        if (chunks.length === 0) {
          return { content: 'No matching notices, documents or help pages were found.' };
        }
        const content = chunks
          .map(
            (chunk, index) =>
              `<source index="${index + 1}" type="${toSourceRef(chunk).type}" title="${escapeXml(chunk.title)}">\n${escapeXml(chunk.content)}\n</source>`,
          )
          .join('\n');
        const seen = new Set<string>();
        const sources = chunks
          .map(toSourceRef)
          .filter((ref) => {
            const key = `${ref.type}:${ref.title}:${ref.href}`;
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
          });
        return { content, sources };
      },
    };

    const myLeaveBalances: AssistantToolDefinition<Record<string, never>> = {
      name: 'get_my_leave_balances',
      description: "Get the current user's own leave balances per leave type. Call this when the user asks how much leave they have left.",
      statusLabel: 'Checking your leave balances',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      requiredPermissions: ['staff.self.leave.view'],
      parseInput: noInput,
      run: async (context) => ({
        content: toModelJson(await this.staffSelf.listLeaveBalances(context.user, page(1, 50))),
      }),
    };

    const myLeaveRequests: AssistantToolDefinition<{ page: number }> = {
      name: 'list_my_leave_requests',
      description: "List the current user's own leave requests, newest first, with status. Call this for questions about the user's own leave applications.",
      statusLabel: 'Checking your leave requests',
      inputSchema: { type: 'object', properties: { page: PAGE_PROPERTY }, additionalProperties: false },
      requiredPermissions: ['staff.self.leave.view'],
      parseInput: (raw) => ({ page: readPage(asObject(raw ?? {}, ['page'])) }),
      run: async (context, input) => ({
        content: toModelJson(await this.staffSelf.listLeaveRequests(context.user, page(input.page))),
      }),
    };

    const myAttendance: AssistantToolDefinition<{ fromDate?: string; toDate?: string }> = {
      name: 'get_my_attendance',
      description: "Get the current user's own staff attendance records for a date range (default: recent records).",
      statusLabel: 'Checking your attendance',
      inputSchema: {
        type: 'object',
        properties: {
          fromDate: { type: 'string', description: 'Start date, YYYY-MM-DD.' },
          toDate: { type: 'string', description: 'End date, YYYY-MM-DD.' },
        },
        additionalProperties: false,
      },
      requiredPermissions: ['staff.self.attendance.view'],
      isEnabled: () => this.featureFlags.isAttendanceEnabled(),
      parseInput: (raw) => {
        const input = asObject(raw ?? {}, ['fromDate', 'toDate']);
        return { fromDate: readDate(input, 'fromDate'), toDate: readDate(input, 'toDate') };
      },
      run: async (context, input) => {
        const query = Object.assign(new StaffSelfAttendanceQueryDto(), {
          page: 1,
          pageSize: 31,
          ...(input.fromDate ? { fromDate: input.fromDate } : {}),
          ...(input.toDate ? { toDate: input.toDate } : {}),
        });
        return { content: toModelJson(await this.staffSelf.listAttendance(context.user, query)) };
      },
    };

    const leaveRequestsTool: AssistantToolDefinition<{ status?: LeaveRequestStatus; page: number }> = {
      name: 'list_leave_requests',
      description: 'List leave requests across the organization (approver/administrator view), newest first. Use status PENDING_APPROVAL for requests awaiting a decision.',
      statusLabel: 'Checking leave requests',
      inputSchema: {
        type: 'object',
        properties: {
          status: { type: 'string', enum: Object.values(LeaveRequestStatus) },
          page: PAGE_PROPERTY,
        },
        additionalProperties: false,
      },
      requiredPermissions: ['leave.view'],
      parseInput: (raw) => {
        const input = asObject(raw ?? {}, ['status', 'page']);
        return { status: readEnum(input, 'status', Object.values(LeaveRequestStatus)), page: readPage(input) };
      },
      run: async (context, input) => {
        const query = Object.assign(new ListLeaveRequestsQueryDto(), {
          page: input.page,
          pageSize: ASSISTANT_LIMITS.toolPageSize,
          ...(input.status ? { status: input.status } : {}),
        });
        return { content: toModelJson(await this.leaveRequests.list(context.user.organizationId, query)) };
      },
    };

    const complaintsTool: AssistantToolDefinition<{ status?: ComplaintStatus; search?: string; page: number }> = {
      name: 'list_complaints',
      description:
        'List complaints the user may see: all complaints for administrators, assigned complaints for maintenance staff, otherwise the complaints the user raised.',
      statusLabel: 'Checking complaints',
      inputSchema: {
        type: 'object',
        properties: {
          status: { type: 'string', enum: Object.values(ComplaintStatus) },
          search: { type: 'string', description: 'Words to match in the title, description or complaint code.' },
          page: PAGE_PROPERTY,
        },
        additionalProperties: false,
      },
      requiredPermissions: ['complaint.view'],
      parseInput: (raw) => {
        const input = asObject(raw ?? {}, ['status', 'search', 'page']);
        return {
          status: readEnum(input, 'status', Object.values(ComplaintStatus)),
          search: readString(input, 'search', { maxLength: 200 }),
          page: readPage(input),
        };
      },
      run: async (context, input) => {
        const scope = await this.complaints.resolveReadScope(context.user, context.permissions);
        const query = Object.assign(new ListComplaintsQueryDto(), {
          page: input.page,
          pageSize: ASSISTANT_LIMITS.toolPageSize,
          ...(input.status ? { status: input.status } : {}),
          ...(input.search ? { search: input.search } : {}),
        });
        return { content: toModelJson(await this.complaints.list(context.user.organizationId, query, scope)) };
      },
    };

    const noticesTool: AssistantToolDefinition<{ search?: string; page: number }> = {
      name: 'list_notices',
      description: 'List the latest notices the user can read, newest first, optionally filtered by words. Use search_knowledge instead to answer questions about notice content.',
      statusLabel: 'Checking notices',
      inputSchema: {
        type: 'object',
        properties: { search: { type: 'string' }, page: PAGE_PROPERTY },
        additionalProperties: false,
      },
      requiredPermissions: ['notice.view'],
      parseInput: (raw) => {
        const input = asObject(raw ?? {}, ['search', 'page']);
        return { search: readString(input, 'search', { maxLength: 200 }), page: readPage(input) };
      },
      run: async (context, input) => {
        const canPublish = context.permissions.includes('notice.publish');
        const query = Object.assign(new ListNoticesQueryDto(), {
          page: input.page,
          pageSize: ASSISTANT_LIMITS.toolPageSize,
          ...(input.search ? { search: input.search } : {}),
        });
        return {
          content: toModelJson(
            await this.notices.list(context.user.organizationId, context.user, query, canPublish),
          ),
        };
      },
    };

    const myProfile: AssistantToolDefinition<Record<string, never>> = {
      name: 'get_my_student_profile',
      description: "Get the current student's own profile (class, section, contact details).",
      statusLabel: 'Checking your profile',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      requiredPermissions: ['student.self.view'],
      parseInput: noInput,
      run: async (context) => ({ content: toModelJson(await this.studentSelf.getProfile(context.user)) }),
    };

    const myFees: AssistantToolDefinition<{ page: number }> = {
      name: 'get_my_fees',
      description: "Get the current student's own fee dues, paid amounts and payment status.",
      statusLabel: 'Checking your fees',
      inputSchema: { type: 'object', properties: { page: PAGE_PROPERTY }, additionalProperties: false },
      requiredPermissions: ['student.self.fee.view'],
      parseInput: (raw) => ({ page: readPage(asObject(raw ?? {}, ['page'])) }),
      run: async (context, input) => ({
        content: toModelJson(await this.studentSelf.listFees(context.user, page(input.page, 20))),
      }),
    };

    const myChildren: AssistantToolDefinition<Record<string, never>> = {
      name: 'list_my_children',
      description: "List the students linked to the current parent's account, with class and section.",
      statusLabel: 'Checking your linked students',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      requiredPermissions: ['parent.portal.view'],
      parseInput: noInput,
      run: async (context) => ({ content: toModelJson(await this.parentSelf.listChildren(context.user)) }),
    };

    const visitorsTool: AssistantToolDefinition<{ date?: string; status?: VisitorStatus; page: number }> = {
      name: 'list_visitors',
      description: "List visitors for a day (default: today), optionally by status. Call this for questions like who is visiting or who hasn't checked out.",
      statusLabel: 'Checking visitors',
      inputSchema: {
        type: 'object',
        properties: {
          date: { type: 'string', description: 'Day, YYYY-MM-DD. Defaults to today.' },
          status: { type: 'string', enum: Object.values(VisitorStatus) },
          page: PAGE_PROPERTY,
        },
        additionalProperties: false,
      },
      requiredPermissions: ['visitor.view'],
      parseInput: (raw) => {
        const input = asObject(raw ?? {}, ['date', 'status', 'page']);
        return {
          date: readDate(input, 'date'),
          status: readEnum(input, 'status', Object.values(VisitorStatus)),
          page: readPage(input),
        };
      },
      run: async (context, input) => {
        const query = Object.assign(new ListVisitorsQueryDto(), {
          page: input.page,
          pageSize: 20,
          date: input.date ?? new Date().toISOString().slice(0, 10),
          ...(input.status ? { status: input.status } : {}),
        });
        return { content: toModelJson(await this.visitors.list(context.user.organizationId, query)) };
      },
    };

    const eventsTool: AssistantToolDefinition<{
      fromDate?: string;
      toDate?: string;
      status?: EventStatus;
      type?: EventType;
      page: number;
    }> = {
      name: 'list_events',
      description:
        "List the institution's events (functions, workshops, competitions, meetings, etc.) with their dates, times, venue and status. " +
        'Defaults to today through the next 30 days. Call this for questions like what is happening today, this week, or when an event is.',
      statusLabel: 'Checking events',
      inputSchema: {
        type: 'object',
        properties: {
          fromDate: { type: 'string', description: 'First day, YYYY-MM-DD. Defaults to today.' },
          toDate: {
            type: 'string',
            description: 'Last day (inclusive), YYYY-MM-DD. Defaults to 30 days after fromDate. For "today" use the same day as fromDate.',
          },
          status: { type: 'string', enum: Object.values(EventStatus) },
          type: { type: 'string', enum: Object.values(EventType) },
          page: PAGE_PROPERTY,
        },
        additionalProperties: false,
      },
      requiredPermissions: ['event.view'],
      parseInput: (raw) => {
        const input = asObject(raw ?? {}, ['fromDate', 'toDate', 'status', 'type', 'page']);
        const fromDate = readDate(input, 'fromDate');
        const toDate = readDate(input, 'toDate');
        if (fromDate && toDate && toDate < fromDate) {
          throw new ToolInputError('toDate must be on or after fromDate');
        }
        return {
          fromDate,
          toDate,
          status: readEnum(input, 'status', Object.values(EventStatus)),
          type: readEnum(input, 'type', Object.values(EventType)),
          page: readPage(input),
        };
      },
      run: async (context, input) => {
        const fromDay = input.fromDate ?? new Date().toISOString().slice(0, 10);
        const toDay = input.toDate ?? addDays(fromDay, 30);
        const query = Object.assign(new ListEventsQueryDto(), {
          page: input.page,
          pageSize: ASSISTANT_LIMITS.toolPageSize,
          // Whole days: from the start of fromDay up to the start of the day after toDay.
          fromDate: `${fromDay}T00:00:00.000Z`,
          toDate: `${addDays(toDay, 1)}T00:00:00.000Z`,
          ...(input.status ? { status: input.status } : {}),
          ...(input.type ? { type: input.type } : {}),
        });
        return { content: toModelJson(await this.events.list(context.user.organizationId, query)) };
      },
    };

    return [
      eventsTool,
      searchKnowledge,
      myLeaveBalances,
      myLeaveRequests,
      myAttendance,
      leaveRequestsTool,
      complaintsTool,
      noticesTool,
      myProfile,
      myFees,
      myChildren,
      visitorsTool,
    ];
  }
}

function addDays(day: string, days: number): string {
  const date = new Date(`${day}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
