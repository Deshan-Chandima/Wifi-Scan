import { loadConfig } from './config';
import { createBackendServer } from './server';

async function main() {
  const config = loadConfig();
  const handle = await createBackendServer(config);
  console.log(
    `[netscope-backend] Listening on http://${config.host}:${config.port} (data: ${config.dataDir})`,
  );

  // Auto-start monitoring only if explicitly requested (default: ready/on)
  if (process.env.NETSCOPE_AUTOSTART !== '0') {
    await handle.monitoring.start().catch((err) => {
      console.error('[netscope-backend] Auto-start monitoring error:', err);
    });
  }

  const shutdown = async () => {
    console.log('[netscope-backend] Shutting down...');
    await handle.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('[netscope-backend] Fatal startup error:', err);
  process.exit(1);
});
