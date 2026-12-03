// server/lib/otpGuard.js
//
// ── THE FIXED PROTOTYPE CODE, AND WHAT IT MAY NOT UNLOCK (audit S1, 3 Dec 2026)
//
// No SMS provider is connected yet. Every one-time code the server issues is
// PROTOTYPE_OTP, or "123456" when that is not set, and the app fills it in by
// itself. That is fine for joining: a code nobody can keep secret still lets a
// new person make a new account.
//
// It is not fine for getting INTO an account that already exists. Anybody who
// knows a person's phone number could "verify" the fixed code, reset that
// person's PIN and be handed a full session. So, on the live server and for as
// long as the code is the fixed one:
//
//   - a PIN cannot be reset by code (POST /api/pin/reset, and the pin_reset
//     code that leads to it);
//   - a registration code never signs anybody into an account that already
//     exists (the "already registered" answer of POST /api/register-symbol).
//
// Local runs and tests keep the old behaviour, so nothing about building and
// testing changes.
//
// And one switch for the day real money is turned on: REAL_MONEY=true makes
// the server refuse to start while the code is still the fixed one. There is
// no real-code path yet, so today that switch cannot be turned on — which is
// the point. When an SMS provider is wired in, PROTOTYPE_OTP_IN_USE becomes
// false where it is wired, and this file is where that is decided.

const PROTOTYPE_OTP_IN_USE = true;

function isProductionDeploy(env = process.env) {
  return env.NODE_ENV === 'production' || String(env.RENDER || '') === 'true';
}

// True when a code may be used to get into an account that already exists.
function codeMayOpenExistingAccount({ env = process.env, prototypeInUse = PROTOTYPE_OTP_IN_USE } = {}) {
  return !(prototypeInUse && isProductionDeploy(env));
}

// Called once at boot. Returns the reason to refuse, or '' to carry on.
function realMoneyRefusal({ env = process.env, prototypeInUse = PROTOTYPE_OTP_IN_USE } = {}) {
  if (String(env.REAL_MONEY || '').trim().toLowerCase() !== 'true') return '';
  if (!prototypeInUse) return '';
  return 'REAL_MONEY is on, but every one-time code is still the fixed prototype code ' +
    '(PROTOTYPE_OTP or 123456). No SMS provider is connected, so real money cannot be ' +
    'switched on. Remove REAL_MONEY, or connect an SMS provider first.';
}

const RESET_OFF = {
  status: 403,
  body: {
    success: false,
    code: 'reset_by_code_off',
    message: 'Resetting a PIN by code is not available yet. If you are locked out, contact GLOOBAL support.',
  },
};

module.exports = { PROTOTYPE_OTP_IN_USE, isProductionDeploy, codeMayOpenExistingAccount, realMoneyRefusal, RESET_OFF };
