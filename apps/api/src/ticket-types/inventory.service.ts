import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ticketTypes, type Database } from '@makemyentry/database';
import { and, eq, isNull, lte, gt, or, sql } from 'drizzle-orm';

export type DbTransaction = Parameters<
  Parameters<Database['transaction']>[0]
>[0];

export interface ReserveItemInput {
  ticketTypeId: string;
  quantity: number;
}

export interface ReservedTicketSnapshot {
  ticketTypeId: string;
  name: string;
  quantity: number;
  unitPriceInPaise: number;
  totalPriceInPaise: number;
}

@Injectable()
export class InventoryService {
  /**
   * Atomically reserves ticket inventory inside a PostgreSQL transaction.
   * Never performs a read-then-write check; uses a conditional UPDATE with row lock.
   */
  async reserveItems(
    tx: DbTransaction,
    eventId: string,
    items: ReserveItemInput[],
  ): Promise<ReservedTicketSnapshot[]> {
    if (items.length === 0) {
      throw new BadRequestException('At least one ticket item is required');
    }

    const sorted = [...items].sort((a, b) =>
      a.ticketTypeId.localeCompare(b.ticketTypeId),
    );

    const seen = new Set<string>();
    for (const item of sorted) {
      if (seen.has(item.ticketTypeId)) {
        throw new BadRequestException(
          'Duplicate ticketTypeId in booking request',
        );
      }
      seen.add(item.ticketTypeId);
      if (!Number.isInteger(item.quantity) || item.quantity < 1) {
        throw new BadRequestException('Ticket quantity must be at least 1');
      }
    }

    const now = new Date();
    const snapshots: ReservedTicketSnapshot[] = [];

    for (const item of sorted) {
      const [updated] = await tx
        .update(ticketTypes)
        .set({
          quantityReserved: sql`${ticketTypes.quantityReserved} + ${item.quantity}`,
        })
        .where(
          and(
            eq(ticketTypes.id, item.ticketTypeId),
            eq(ticketTypes.eventId, eventId),
            eq(ticketTypes.status, 'active'),
            lte(ticketTypes.minPerOrder, item.quantity),
            sql`${ticketTypes.maxPerOrder} >= ${item.quantity}`,
            or(
              isNull(ticketTypes.salesStartAt),
              lte(ticketTypes.salesStartAt, now),
            ),
            or(
              isNull(ticketTypes.salesEndAt),
              gt(ticketTypes.salesEndAt, now),
            ),
            sql`(${ticketTypes.quantity} - ${ticketTypes.quantitySold} - ${ticketTypes.quantityReserved}) >= ${item.quantity}`,
          ),
        )
        .returning({
          id: ticketTypes.id,
          name: ticketTypes.name,
          priceInPaise: ticketTypes.priceInPaise,
        });

      if (!updated) {
        await this.throwSpecificReservationError(tx, eventId, item, now);
      }

      snapshots.push({
        ticketTypeId: updated.id,
        name: updated.name,
        quantity: item.quantity,
        unitPriceInPaise: updated.priceInPaise,
        totalPriceInPaise: item.quantity * updated.priceInPaise,
      });
    }

    return snapshots;
  }

  private async throwSpecificReservationError(
    tx: DbTransaction,
    eventId: string,
    item: ReserveItemInput,
    now: Date,
  ): Promise<never> {
    const [row] = await tx
      .select()
      .from(ticketTypes)
      .where(
        and(
          eq(ticketTypes.id, item.ticketTypeId),
          eq(ticketTypes.eventId, eventId),
        ),
      )
      .limit(1);

    if (!row) {
      throw new NotFoundException('Ticket type not found for this event');
    }
    if (row.status !== 'active') {
      throw new ConflictException(`Ticket type "${row.name}" is not active`);
    }
    if (row.salesStartAt && row.salesStartAt > now) {
      throw new BadRequestException(
        `Ticket sales for "${row.name}" have not started yet`,
      );
    }
    if (row.salesEndAt && row.salesEndAt <= now) {
      throw new BadRequestException(
        `Ticket sales for "${row.name}" have ended`,
      );
    }
    if (
      item.quantity < row.minPerOrder ||
      item.quantity > row.maxPerOrder
    ) {
      throw new BadRequestException(
        `Quantity for "${row.name}" must be between ${row.minPerOrder} and ${row.maxPerOrder}`,
      );
    }

    throw new ConflictException(
      `Insufficient inventory available for "${row.name}"`,
    );
  }

  async convertReservedToSold(
    tx: DbTransaction,
    items: ReserveItemInput[],
  ): Promise<void> {
    const sorted = [...items].sort((a, b) =>
      a.ticketTypeId.localeCompare(b.ticketTypeId),
    );

    for (const item of sorted) {
      const [updated] = await tx
        .update(ticketTypes)
        .set({
          quantityReserved: sql`${ticketTypes.quantityReserved} - ${item.quantity}`,
          quantitySold: sql`${ticketTypes.quantitySold} + ${item.quantity}`,
        })
        .where(
          and(
            eq(ticketTypes.id, item.ticketTypeId),
            sql`${ticketTypes.quantityReserved} >= ${item.quantity}`,
          ),
        )
        .returning({ id: ticketTypes.id });

      if (!updated) {
        throw new ConflictException(
          'Reserved inventory state mismatch during confirmation',
        );
      }
    }
  }

  async releaseReserved(
    tx: DbTransaction,
    items: ReserveItemInput[],
  ): Promise<void> {
    const sorted = [...items].sort((a, b) =>
      a.ticketTypeId.localeCompare(b.ticketTypeId),
    );

    for (const item of sorted) {
      await tx
        .update(ticketTypes)
        .set({
          quantityReserved: sql`GREATEST(0, ${ticketTypes.quantityReserved} - ${item.quantity})`,
        })
        .where(eq(ticketTypes.id, item.ticketTypeId));
    }
  }
}
