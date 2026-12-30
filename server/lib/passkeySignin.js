// Sign in with the phone's fingerprint / face alone (30 Dec 2026).
//
// Helloo's way in: the number or GLOOBAL ID, then the phone's fingerprint or
// face — no PIN. The passkey GLOOBAL turned on is the whole check: the phone
// that holds it AND the finger or face that unlocks it, so the phone must
// verify the person (userVerification 'required', and the answer must say
// it did), not just be touched.
//
// A passkey is only ever made inside GLOOBAL (after the PIN). An account
// without one is told to turn it on there (code no_passkey). The new-phone
// code (lib/trustedDevice.js) is not asked: a passkey can only answer from
// the phone that holds it.
//
//   POST /api/passkey/signin/options { identifier }            → request options
//   POST /api/passkey/signin/verify  { identifier, response, app } → { token, user }

function createPasskeySignin(deps) {
  const {
    User, Pin, findUser, getWebAuthnServer, getWebAuthnConfig, stashChallenge, consumeChallenge,
    sessionToken, publicUserPayload, recordAudit = () => {}, limits = [],
  } = deps;

  async function userFor(identifier) {
    const id = String(identifier || '').trim().slice(0, 64);
    if (!id) return null;
    const resolved = findUser ? await findUser(id) : null;
    return (resolved && resolved.user) || (await User.findOne({ symbolId: id }));
  }
  const appOf = (req) => String((req.body && req.body.app) || '').slice(0, 20);

  async function options(req, res) {
    try {
      const user = await userFor(req.body && req.body.identifier);
      if (!user) return res.status(404).json({ code: 'no_account', message: 'No GLOOBAL ID has that number or ID.' });
      const passkeys = Array.isArray(user.passkeys) ? user.passkeys : [];
      if (!passkeys.length) {
        return res.status(404).json({ code: 'no_passkey', message: 'Fingerprint / face is not turned on for this GLOOBAL ID yet. Turn it on in GLOOBAL, then sign in here with it.' });
      }
      const { generateAuthenticationOptions } = await getWebAuthnServer();
      const { rpID } = getWebAuthnConfig(req);
      const opts = await generateAuthenticationOptions({
        rpID,
        allowCredentials: passkeys.map((p) => ({ id: p.id, transports: p.transports || [] })),
        userVerification: 'required',
      });
      await stashChallenge(user, opts.challenge);
      return res.status(200).json(opts);
    } catch (error) {
      console.error('Passkey sign-in options error:', error);
      return res.status(500).json({ message: 'Could not start the fingerprint check. Try again.' });
    }
  }

  async function verify(req, res) {
    try {
      const response = req.body && req.body.response;
      const user = await userFor(req.body && req.body.identifier);
      if (!user || !response || typeof response !== 'object') return res.status(400).json({ code: 'not_started', message: 'Start again: type your number or ID.' });
      const passkeys = Array.isArray(user.passkeys) ? user.passkeys : [];
      const passkey = passkeys.find((p) => p.id === response.id);
      if (!passkey) return res.status(404).json({ code: 'other_passkey', message: "This phone's fingerprint is not the one turned on for this GLOOBAL ID." });
      // One use, and only while fresh (GLB-25): the same answer can't sign in twice.
      const challenge = await consumeChallenge(user);
      if (!challenge) return res.status(400).json({ code: 'expired', message: 'That took too long. Try again.', challengeExpired: true });
      const { verifyAuthenticationResponse } = await getWebAuthnServer();
      const { rpID, origin } = getWebAuthnConfig(req);
      let verification = null;
      try {
        verification = await verifyAuthenticationResponse({
          response,
          expectedChallenge: challenge,
          expectedOrigin: origin,
          expectedRPID: rpID,
          requireUserVerification: true,
          credential: { id: passkey.id, publicKey: new Uint8Array(passkey.publicKey), counter: passkey.counter, transports: passkey.transports || [] },
        });
      } catch (error) {
        verification = null;
      }
      if (!verification || !verification.verified) {
        recordAudit({ userId: user._id, action: 'signin.passkey', status: 'failed', message: 'Fingerprint / face sign-in refused', req, metadata: { symbolId: user.symbolId, app: appOf(req) } });
        return res.status(401).json({ code: 'refused', message: "The fingerprint / face check didn't pass. Try again." });
      }
      passkey.counter = verification.authenticationInfo.newCounter;
      user.passkeys = passkeys;
      if (typeof user.markModified === 'function') user.markModified('passkeys');
      await user.save();
      await Pin.updateOne({ userId: user._id }, { $set: { lastVerifiedAt: new Date() } });
      recordAudit({ userId: user._id, action: 'signin.passkey', status: 'success', message: 'Signed in with fingerprint / face', req, metadata: { symbolId: user.symbolId, app: appOf(req) } });
      return res.status(200).json({ message: 'Signed in.', token: await sessionToken(req, user, appOf(req) || undefined), user: await publicUserPayload(user) });
    } catch (error) {
      console.error('Passkey sign-in verify error:', error);
      return res.status(500).json({ message: 'Could not finish signing in. Try again.' });
    }
  }

  function mount(app) {
    app.post('/api/passkey/signin/options', ...limits, options);
    app.post('/api/passkey/signin/verify', ...limits, verify);
  }
  return { mount, options, verify };
}

module.exports = { createPasskeySignin };
