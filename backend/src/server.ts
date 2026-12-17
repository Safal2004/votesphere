import { createApp } from './app.js';
import { closeDatabase, connectDatabase } from './db.js';
import { config } from './config.js';

async function main() {
  await connectDatabase();
  const server = createApp().listen(config.port, () => console.log(`VoteSphere API listening on ${config.port}`));
  const shutdown = async () => { console.log('Shutting down'); server.close(async () => { await closeDatabase(); process.exit(0); }); };
  process.on('SIGTERM', shutdown); process.on('SIGINT', shutdown);
}
main().catch(error => { console.error('Unable to start server', error); process.exit(1); });
