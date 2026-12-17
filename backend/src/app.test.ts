import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createApp } from './app.js';
import { closeDatabase, connectDatabase } from './db.js';

let mongo: MongoMemoryServer; const app = createApp();
beforeAll(async () => { mongo = await MongoMemoryServer.create(); await connectDatabase(mongo.getUri(), 'test'); });
afterAll(async () => { await closeDatabase(); await mongo?.stop(); });
describe('VoteSphere API', () => {
  it('returns health', async () => expect((await request(app).get('/api/health')).body).toEqual({ status: 'ok' }));
  it('returns seeded results', async () => { const response = await request(app).get('/api/results'); expect(response.status).toBe(200); expect(response.body.results).toHaveLength(5); });
  it('records a valid vote atomically', async () => { const first = await request(app).post('/api/vote').send({ language: 'Python' }); const second = await request(app).post('/api/vote').send({ language: 'Python' }); expect(first.status).toBe(201); expect(second.body.results.find((r: any) => r.language === 'Python').votes).toBe(2); });
  it('rejects an invalid language', async () => expect((await request(app).post('/api/vote').send({ language: 'Rust' })).status).toBe(400));
});
