import 'server-only';

// Proves to the database that a call comes from this server (see contact_gate and
// login_gate_ok). Without the variable (local development) the database accepts the call
// only while contact_gate is empty.
export function serverToken(): { p_token?: string } {
  const token = process.env.CONTACT_SUBMIT_TOKEN;
  return token ? { p_token: token } : {};
}
