import rateLimit from "express-rate-limit";

/**
 * Rate limiter for login endpoint: max 10 attempts per 15 minutes per IP.
 */
export const loginRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: "Demasiados intentos de inicio de sesión. Intenta de nuevo en 15 minutos.",
  },
});

/**
 * Rate limiter for registration: max 3 attempts per 15 minutes per IP.
 * More restrictive than login to prevent mass account creation.
 */
export const registerLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 3,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: "Demasiados intentos de registro. Intenta de nuevo en 15 minutos.",
  },
});

/**
 * Prevent accidental or abusive bursts against the encrypted vault endpoints.
 * Limits are per client IP and intentionally leave room for normal daily use.
 */
export const vaultReadLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: "Demasiadas consultas a la bóveda. Intenta de nuevo en unos minutos.",
  },
});

export const vaultWriteLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: "Demasiados guardados de la bóveda. Espera unos minutos antes de reintentar.",
  },
});
