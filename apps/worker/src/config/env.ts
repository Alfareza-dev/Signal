export const workerEnv = {
  databaseUrl: process.env.DATABASE_URL || '',
  redisUrl:
    process.env.REDIS_URL ||
    `redis://${process.env.REDIS_HOST || '127.0.0.1'}:${process.env.REDIS_PORT || '6379'}`,
  nodeEnv: process.env.NODE_ENV || 'development',
};
