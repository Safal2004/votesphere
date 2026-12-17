import cors from 'cors';
import express, { NextFunction, Request, Response } from 'express';
import pinoHttp from 'pino-http';
import { db } from './db.js';
import { config } from './config.js';

export const LANGUAGES = ['Python', 'Java', 'JavaScript', 'Go', 'C++'] as const;
export type Language = (typeof LANGUAGES)[number];

async function seedLanguages() {
  await db().collection('votes').bulkWrite(LANGUAGES.map(language => ({
    updateOne: { filter: { language }, update: { $setOnInsert: { language, count: 0, updatedAt: new Date() } }, upsert: true }
  })));
}
async function results() {
  await seedLanguages();
  const rows = await db().collection<{ language: Language; count: number }>('votes').find({}, { projection: { _id: 0 } }).toArray();
  const ordered = LANGUAGES.map(language => rows.find(row => row.language === language) ?? { language, count: 0 });
  const totalVotes = ordered.reduce((total, row) => total + row.count, 0);
  return { totalVotes, results: ordered.map(row => ({ language: row.language, votes: row.count, percentage: totalVotes ? Math.round((row.count / totalVotes) * 1000) / 10 : 0 })) };
}
export function createApp() {
  const app = express();
  app.use(pinoHttp()); app.use(cors({ origin: config.corsOrigin })); app.use(express.json());
  app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));
  app.get('/api/languages', async (_req, res, next) => { try { res.json(await results()); } catch (error) { next(error); } });
  app.get('/api/results', async (_req, res, next) => { try { res.json(await results()); } catch (error) { next(error); } });
  app.post('/api/vote', async (req, res, next) => {
    try {
      const { language } = req.body as { language?: string };
      if (!language || !LANGUAGES.includes(language as Language)) return res.status(400).json({ error: 'language must be one of: ' + LANGUAGES.join(', ') });
      await seedLanguages();
      await db().collection('votes').updateOne({ language }, { $inc: { count: 1 }, $set: { updatedAt: new Date() } });
      req.log.info({ language }, 'Vote recorded');
      res.status(201).json(await results());
    } catch (error) { next(error); }
  });
  app.use((_req, res) => res.status(404).json({ error: 'Route not found' }));
  app.use((error: Error, _req: Request, res: Response, _next: NextFunction) => { console.error(error); res.status(500).json({ error: 'Internal server error' }); });
  return app;
}
