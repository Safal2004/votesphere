import { Db, MongoClient } from 'mongodb';
import { config } from './config.js';

let client: MongoClient | undefined;
let database: Db | undefined;

export async function connectDatabase(uri = config.mongoUri, name = config.mongoDatabase): Promise<Db> {
  client = new MongoClient(uri);
  await client.connect();
  database = client.db(name);
  await database.collection('votes').createIndex({ language: 1 }, { unique: true });
  console.log('MongoDB connected');
  return database;
}
export function db(): Db {
  if (!database) throw new Error('Database is not connected');
  return database;
}
export async function closeDatabase() { await client?.close(); client = undefined; database = undefined; }
