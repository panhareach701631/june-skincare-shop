const rateLimit = require('express-rate-limit');

const isTest = process.env.NODE_ENV === 'test';

function makeLimiter({ windowMs, max, message }) {
  return rateLimit({
    windowMs,
    max: isTest ? max * 100 : max,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: message },
  });
}

const apiGeneralLimiter = makeLimiter({
  windowMs: 15 * 60 * 1000,
  max: 400,
  message: 'Too many requests from this IP. Please try again shortly.',
});

const checkoutLimiter = makeLimiter({
  windowMs: 15 * 60 * 1000,
  max: 30,
  message: 'Too many checkout attempts. Please wait a few minutes and try again.',
});

const trackingLimiter = makeLimiter({
  windowMs: 15 * 60 * 1000,
  max: 60,
  message: 'Too many order lookup attempts. Please try again later.',
});

const authLimiter = makeLimiter({
  windowMs: 15 * 60 * 1000,
  max: 20,
  message: 'Too many login attempts. Please wait 15 minutes before trying again.',
});

module.exports = {
  apiGeneralLimiter,
  checkoutLimiter,
  trackingLimiter,
  authLimiter,
};
