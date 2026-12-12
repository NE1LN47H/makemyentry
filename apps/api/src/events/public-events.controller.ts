import {
  Controller,
  Get,
  Headers,
  Param,
  ParseUUIDPipe,
  Query,
} from '@nestjs/common';
import { ListPublicEventsQueryDto } from './dto/list-public-events.query.js';
import { EventsService } from './events.service.js';

@Controller('events')
export class PublicEventsController {
  constructor(private readonly eventsService: EventsService) {}

  @Get()
  async listPublic(@Query() query: ListPublicEventsQueryDto) {
    return this.eventsService.listPublicEvents(query);
  }

  @Get(':eventId')
  async getPublicDetail(
    @Param('eventId', new ParseUUIDPipe()) eventId: string,
    @Headers('x-event-access-code') headerCode?: string,
    @Query('accessCode') queryCode?: string,
  ) {
    const event = await this.eventsService.getPublicEventDetail(
      eventId,
      headerCode ?? queryCode,
    );
    return { event, ticketTypes: event.ticketTypes };
  }
}
