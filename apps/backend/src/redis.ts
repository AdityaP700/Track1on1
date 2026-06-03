import { createClient } from 'redis';
import config from './config.js';

export const redis = createClient({
  url: config.REDIS_URL,
});

redis.on('error', (err) => console.error('Redis Client Error', err));
redis.on('connect', () => console.log('✓ Redis connected'));

export async function connectRedis() {
  if (!redis.isOpen) {
    await redis.connect();
  }
}

export async function disconnectRedis() {
  if (redis.isOpen) {
    await redis.disconnect();
  }
}
