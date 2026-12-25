import type { Response } from 'express';
import type { SSEEventMessage } from '../../../shared/types.js';

class EventBus {
  private clients = new Set<Response>();

  addClient(res: Response): void {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    this.clients.add(res);
    this.sendTo(res, {
      type: 'connected',
      payload: { clients: this.clients.size },
      timestamp: Date.now(),
    });

    const heartbeat = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(heartbeat);
        this.clients.delete(res);
      }
    }, 25_000);

    res.on('close', () => {
      clearInterval(heartbeat);
      this.clients.delete(res);
    });
  }

  private sendTo(res: Response, message: SSEEventMessage): void {
    try {
      res.write(`data: ${JSON.stringify(message)}\n\n`);
    } catch {
      this.clients.delete(res);
    }
  }

  broadcast(type: SSEEventMessage['type'], payload: unknown): void {
    const msg: SSEEventMessage = {
      type,
      payload,
      timestamp: Date.now(),
    };
    for (const client of this.clients) {
      this.sendTo(client, msg);
    }
  }

  get clientCount(): number {
    return this.clients.size;
  }
}

export const eventBus = new EventBus();
