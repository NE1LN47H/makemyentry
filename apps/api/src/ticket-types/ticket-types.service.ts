import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { events, ticketTypes } from '@makemyentry/database';
import { and, asc, eq } from 'drizzle-orm';
import { DatabaseService } from '../database/database.service.js';
import type { CreateTicketTypeDto } from './dto/create-ticket-type.dto.js';
import type { UpdateTicketTypeDto } from './dto/update-ticket-type.dto.js';

function isUniqueViolation(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }
  const err = error as { code?: unknown; cause?: { code?: unknown } };
  return err.code === '23505' || err.cause?.code === '23505';
}

function toTicketTypeResponse(row: typeof ticketTypes.$inferSelect) {
  return {
    ...row,
    available: Math.max(0, row.quantity - row.quantitySold - row.quantityReserved),
  };
}

@Injectable()
export class TicketTypesService {
  constructor(private readonly databaseService: DatabaseService) {}

  private async assertEventBelongsToOrganizer(
    organizerId: string,
    eventId: string,
  ): Promise<void> {
    const [event] = await this.databaseService.db
      .select({ id: events.id })
      .from(events)
      .where(
        and(eq(events.id, eventId), eq(events.organizerId, organizerId)),
      )
      .limit(1);

    if (!event) {
      throw new NotFoundException('Event not found for this organizer');
    }
  }

  private assertLimitsAndSalesWindow(
    minPerOrder: number,
    maxPerOrder: number,
    salesStartAt: Date | null,
    salesEndAt: Date | null,
  ): void {
    if (maxPerOrder < minPerOrder) {
      throw new BadRequestException(
        'maxPerOrder must be greater than or equal to minPerOrder',
      );
    }
    if (salesStartAt && salesEndAt && salesEndAt <= salesStartAt) {
      throw new BadRequestException(
        'salesEndAt must be after salesStartAt',
      );
    }
  }

  async create(
    organizerId: string,
    eventId: string,
    dto: CreateTicketTypeDto,
  ) {
    await this.assertEventBelongsToOrganizer(organizerId, eventId);

    const minPerOrder = dto.minPerOrder ?? 1;
    const maxPerOrder = dto.maxPerOrder ?? 4;
    const salesStartAt = dto.salesStartAt ? new Date(dto.salesStartAt) : null;
    const salesEndAt = dto.salesEndAt ? new Date(dto.salesEndAt) : null;

    this.assertLimitsAndSalesWindow(
      minPerOrder,
      maxPerOrder,
      salesStartAt,
      salesEndAt,
    );

    try {
      const [created] = await this.databaseService.db
        .insert(ticketTypes)
        .values({
          eventId,
          name: dto.name.trim(),
          description: dto.description ?? null,
          priceInPaise: dto.priceInPaise,
          quantity: dto.quantity,
          minPerOrder,
          maxPerOrder,
          salesStartAt,
          salesEndAt,
          status: dto.status ?? 'active',
        })
        .returning();

      return toTicketTypeResponse(created);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException(
          'A ticket type with this name already exists for this event',
        );
      }
      throw error;
    }
  }

  async listForEvent(organizerId: string, eventId: string) {
    await this.assertEventBelongsToOrganizer(organizerId, eventId);

    const rows = await this.databaseService.db
      .select()
      .from(ticketTypes)
      .where(eq(ticketTypes.eventId, eventId))
      .orderBy(asc(ticketTypes.priceInPaise), asc(ticketTypes.createdAt));

    return rows.map(toTicketTypeResponse);
  }

  async update(
    organizerId: string,
    eventId: string,
    ticketTypeId: string,
    dto: UpdateTicketTypeDto,
  ) {
    await this.assertEventBelongsToOrganizer(organizerId, eventId);

    const [existing] = await this.databaseService.db
      .select()
      .from(ticketTypes)
      .where(
        and(
          eq(ticketTypes.id, ticketTypeId),
          eq(ticketTypes.eventId, eventId),
        ),
      )
      .limit(1);

    if (!existing) {
      throw new NotFoundException('Ticket type not found');
    }

    const nextMin = dto.minPerOrder ?? existing.minPerOrder;
    const nextMax = dto.maxPerOrder ?? existing.maxPerOrder;
    const nextStart = dto.salesStartAt
      ? new Date(dto.salesStartAt)
      : existing.salesStartAt;
    const nextEnd = dto.salesEndAt
      ? new Date(dto.salesEndAt)
      : existing.salesEndAt;

    this.assertLimitsAndSalesWindow(nextMin, nextMax, nextStart, nextEnd);

    if (
      dto.quantity !== undefined &&
      dto.quantity < existing.quantitySold + existing.quantityReserved
    ) {
      throw new ConflictException(
        'Quantity cannot be reduced below sold and reserved inventory',
      );
    }

    const updates: Partial<typeof ticketTypes.$inferInsert> = {};
    if (dto.name !== undefined) updates.name = dto.name.trim();
    if (dto.description !== undefined) updates.description = dto.description;
    if (dto.priceInPaise !== undefined) updates.priceInPaise = dto.priceInPaise;
    if (dto.quantity !== undefined) updates.quantity = dto.quantity;
    if (dto.minPerOrder !== undefined) updates.minPerOrder = dto.minPerOrder;
    if (dto.maxPerOrder !== undefined) updates.maxPerOrder = dto.maxPerOrder;
    if (dto.salesStartAt !== undefined) updates.salesStartAt = nextStart;
    if (dto.salesEndAt !== undefined) updates.salesEndAt = nextEnd;
    if (dto.status !== undefined) updates.status = dto.status;

    if (Object.keys(updates).length === 0) {
      return toTicketTypeResponse(existing);
    }

    try {
      const [updated] = await this.databaseService.db
        .update(ticketTypes)
        .set(updates)
        .where(
          and(
            eq(ticketTypes.id, ticketTypeId),
            eq(ticketTypes.eventId, eventId),
          ),
        )
        .returning();

      return toTicketTypeResponse(updated);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException(
          'A ticket type with this name already exists for this event',
        );
      }
      throw error;
    }
  }
}
