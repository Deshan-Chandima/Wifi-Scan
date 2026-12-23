import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { Socket } from 'socket.io';

export function constantTimeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function isLoopbackAddress(addr: string | undefined): boolean {
  if (!addr) return false;
  return (
    addr === '127.0.0.1' ||
    addr === '::1' ||
    addr === '::ffff:127.0.0.1' ||
    addr.startsWith('127.')
  );
}

export function createAuthMiddleware(expectedToken: string, allowNoAuth = false) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!isLoopbackAddress(req.socket.remoteAddress)) {
      res.status(403).json({ error: 'Local loopback connections only.' });
      return;
    }
    if (req.path === '/api/health') {
      next();
      return;
    }
    if (allowNoAuth) {
      next();
      return;
    }

    const header = req.header('authorization') || '';
    const xToken = req.header('x-netscope-token') || '';
    const bearer = header.toLowerCase().startsWith('bearer ') ? header.slice(7).trim() : '';
    const candidate = bearer || xToken;

    if (!candidate || !constantTimeEqual(candidate, expectedToken)) {
      res.status(401).json({ error: 'Unauthorized: valid local session token required.' });
      return;
    }

    next();
  };
}

export function createSocketAuthMiddleware(expectedToken: string, allowNoAuth = false) {
  return (socket: Socket, next: (err?: Error) => void): void => {
    if (!isLoopbackAddress(socket.handshake.address)) {
      next(new Error('Local loopback connections only.'));
      return;
    }
    if (allowNoAuth) {
      next();
      return;
    }
    const authToken =
      typeof socket.handshake.auth?.token === 'string'
        ? socket.handshake.auth.token
        : typeof socket.handshake.headers['x-netscope-token'] === 'string'
          ? socket.handshake.headers['x-netscope-token']
          : '';
    if (!authToken || !constantTimeEqual(authToken, expectedToken)) {
      next(new Error('Unauthorized Socket.IO connection.'));
      return;
    }
    next();
  };
}
