/**
 * MongoDB Connection
 * Used for email monitoring state
 */

import mongoose from 'mongoose';
import logger from '../utils/logger.js';

let isConnected = false;
let connecting = null;
let listenersAttached = false;

/**
 * Connect to MongoDB. Concurrent callers share one in-flight attempt, so the
 * gateway retry loop, beWatcher and the brief cannot race mongoose.connect().
 * @param {string} mongoUri - MongoDB connection string
 * @returns {Promise<void>}
 */
export async function connectMongo(mongoUri) {
  if (isConnected) {
    logger.debug('[MongoDB] Already connected');
    return;
  }

  if (!mongoUri) {
    throw new Error('MongoDB URI is required in config.database.mongoUri');
  }

  if (connecting) return connecting;

  connecting = (async () => {
    try {
      await mongoose.connect(mongoUri, {
        serverSelectionTimeoutMS: 5000,
      });

      isConnected = true;
      logger.success('[MongoDB] Connected successfully');

      if (!listenersAttached) {
        listenersAttached = true;
        mongoose.connection.on('disconnected', () => {
          logger.warn('[MongoDB] Disconnected');
          isConnected = false;
        });
        // mongoose reconnects on its own after a drop; track it
        mongoose.connection.on('connected', () => {
          isConnected = true;
        });
        mongoose.connection.on('error', (err) => {
          logger.error('[MongoDB] Connection error:', err.message);
        });
      }
    } catch (err) {
      logger.error('[MongoDB] Failed to connect:', err.message);
      // A failed initial connect leaves mongoose half-open; reset before retrying
      await mongoose.disconnect().catch(() => {});
      throw err;
    } finally {
      connecting = null;
    }
  })();

  return connecting;
}

/**
 * Connect to MongoDB, retrying with backoff until it succeeds.
 * Used at startup: after a reboot the bot can come up before mongod does.
 * @param {string} mongoUri
 * @param {Object} [opts]
 * @param {number} [opts.initialDelayMs=2000]
 * @param {number} [opts.maxDelayMs=300000]
 * @param {Function} [opts.connect=connectMongo] - injectable for tests
 * @returns {Promise<void>} resolves once connected (never rejects for connection errors)
 */
export async function connectMongoWithRetry(mongoUri, opts = {}) {
  const { initialDelayMs = 2000, maxDelayMs = 300000, connect = connectMongo } = opts;
  let delay = initialDelayMs;
  for (let attempt = 1; ; attempt++) {
    try {
      await connect(mongoUri);
      if (attempt > 1) logger.success(`[MongoDB] Connected after ${attempt} attempts`);
      return;
    } catch (err) {
      logger.warn(`[MongoDB] Attempt ${attempt} failed (${err.message}); retrying in ${Math.round(delay / 1000)}s`);
      await new Promise((r) => setTimeout(r, delay));
      delay = Math.min(delay * 2, maxDelayMs);
    }
  }
}

/**
 * Disconnect from MongoDB
 * @returns {Promise<void>}
 */
export async function disconnectMongo() {
  if (!isConnected) {
    return;
  }

  try {
    await mongoose.disconnect();
    isConnected = false;
    logger.info('[MongoDB] Disconnected');
  } catch (err) {
    logger.error('[MongoDB] Failed to disconnect:', err.message);
    throw err;
  }
}

/**
 * Check if MongoDB is connected
 * @returns {boolean}
 */
export function isMongoConnected() {
  return isConnected;
}

export default {
  connectMongo,
  connectMongoWithRetry,
  disconnectMongo,
  isMongoConnected,
};
