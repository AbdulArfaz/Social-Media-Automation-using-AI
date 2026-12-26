import Redis from "ioredis";

export const redisConnection = new Redis(process.env.REDIS_URL, {
  maxRetriesPerRequest: null,
});

redisConnection.on("connect", () => {
  console.log("Redis connecting...");
});

redisConnection.on("ready", () => {
  console.log("Redis connection established!");
});

redisConnection.on("error", (err) => {
  console.error("Redis connection error:", err.message);
});