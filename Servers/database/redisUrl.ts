/** On its own, so that a module can read the address without opening the connection of redis.ts. */
export const REDIS_URL = process.env.REDIS_URL || "redis://localhost:6379/0";
