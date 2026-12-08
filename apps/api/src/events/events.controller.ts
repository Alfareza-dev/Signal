import { Controller, Get, Req, Res, UseGuards } from '@nestjs/common';
import type { Request, Response } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import {
  AuthenticatedRequest,
  requireActorId,
} from '../prisma/ownership.service';
import { EventsService } from './events.service';

@UseGuards(JwtAuthGuard)
@Controller('events')
export class EventsController {
  constructor(private readonly eventsService: EventsService) {}

  @Get('stream')
  stream(
    @Req() req: Request & AuthenticatedRequest,
    @Res() res: Response
  ) {
    const ownerId = requireActorId(req);

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const safeWrite = (chunk: string) => {
      if (res.writableEnded || res.destroyed) return;
      res.write(chunk);
    };

    safeWrite(`: connected\n\n`);

    const unsubscribe = this.eventsService.subscribeUser(ownerId, (event) => {
      safeWrite(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
    });

    const keepalive = setInterval(() => {
      safeWrite(`: ping\n\n`);
    }, 20_000);

    req.on('close', () => {
      clearInterval(keepalive);
      unsubscribe();
      if (!res.writableEnded) {
        res.end();
      }
    });
  }
}
