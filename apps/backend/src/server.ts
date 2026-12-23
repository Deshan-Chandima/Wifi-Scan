import http from 'node:http';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { Server as SocketIOServer } from 'socket.io';
import type { BackendConfig } from './config';
import { getPrisma, disconnectPrisma } from './database/client';
import { createAuthMiddleware, createSocketAuthMiddleware } from './security/auth';
import { SecretVault } from './security/secrets';
import { EventService } from './events/eventBus';
import { MonitoringService } from './services/monitoringService';
import { createApiRouter } from './api/routes';

export interface BackendServerHandle {
  server: http.Server;
  io: SocketIOServer;
  monitoring: MonitoringService;
  close: () => Promise<void>;
}

export async function createBackendServer(config: BackendConfig): Promise<BackendServerHandle> {
  const prisma = getPrisma();
  const vault = new SecretVault(config.dataDir, process.env.NETSCOPE_VAULT_KEY);
  const events = new EventService(prisma);
  const monitoring = new MonitoringService(prisma, events, vault, config);

  const app = express();
  app.use(helmet({ crossOriginResourcePolicy: false }));
  app.use(
    cors({
      origin: (origin, cb) => {
        if (!origin) {
          cb(null, true);
          return;
        }
        const ok =
          /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin) ||
          origin.startsWith('file://');
        cb(null, ok);
      },
      credentials: false,
    }),
  );
  app.use(express.json({ limit: '2mb' }));
  app.use(createAuthMiddleware(config.sessionToken, config.authDisabledForDev));
  app.use('/api', createApiRouter(prisma, monitoring, vault));

  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    const message = err instanceof Error ? err.message : 'Internal server error';
    console.error('[netscope-backend]', message);
    res.status(500).json({ error: message });
  });

  const server = http.createServer(app);
  const io = new SocketIOServer(server, {
    cors: {
      origin: (origin, cb) => {
        if (!origin || /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin)) {
          cb(null, true);
        } else {
          cb(new Error('Origin denied'));
        }
      },
    },
  });
  io.use(createSocketAuthMiddleware(config.sessionToken, config.authDisabledForDev));
  events.attachSocket(io);

  io.on('connection', async (socket) => {
    const status = await monitoring.getSystemStatus().catch(() => null);
    if (status) socket.emit('system:status', status);
  });

  await monitoring.initialize();

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(config.port, config.host, () => resolve());
  });

  const close = async () => {
    await monitoring.stop().catch(() => undefined);
    await new Promise<void>((res) => io.close(() => res()));
    await new Promise<void>((res) => server.close(() => res()));
    await disconnectPrisma();
  };

  return { server, io, monitoring, close };
}
