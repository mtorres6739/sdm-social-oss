import * as oauth from "oauth4webapi";

// Fixed endpoints from each issuer's OAuth authorization server metadata.
const providers = {
  zuops: {
    issuer: "https://zuops.com",
    registration_endpoint: "https://zuops.com/oauth/register",
    authorization_endpoint: "https://zuops.com/oauth/authorize",
    token_endpoint: "https://zuops.com/oauth/token",
    scope: "zuops",
    resource: "https://zuops.com/mcp",
    grant_types: ["authorization_code"],
  },
  zernio: {
    issuer: "https://zernio.com",
    registration_endpoint: "https://zernio.com/api/oauth/register",
    authorization_endpoint: "https://zernio.com/oauth/authorize",
    token_endpoint: "https://zernio.com/api/oauth/token",
    revocation_endpoint: "https://zernio.com/api/oauth/revoke",
    authorization_response_iss_parameter_supported: true,
    scope: "accounts:read accounts:write posts:read posts:write files:write",
    grant_types: ["authorization_code", "refresh_token"],
  },
};
export const providerNames = Object.keys(providers);
const apiKey = (name) => process.env[name.toUpperCase() + "_API_KEY"];
const pending = new Map();
export const pendingSnapshot = () =>
  [...pending].filter(([, entry]) => entry.expires > Date.now());
export function restorePending(rows = []) {
  pending.clear();
  for (const [id, value] of rows)
    if (value.expires > Date.now()) pending.set(id, value);
}
const registering = new Map();
const refreshing = new Map();
const registrations = new Map();
let grants = {};
let onChange;
function invalid(message) {
  throw Object.assign(new Error(message), { status: 400 });
}
function config(name) {
  if (!providerNames.includes(name)) invalid("Unknown integration.");
  return providers[name];
}
export function configureGrants(saved, persist) {
  grants = saved || {};
  onChange = persist;
}
export function grantSnapshot() {
  return grants;
}
export function connectionMode(name) {
  const grant = grants[name];
  if (!grant) return apiKey(name) ? "key" : "offline";
  if (
    grant.expired ||
    (!grant.refresh_token && grant.until && grant.until <= Date.now())
  )
    return "expired";
  return "oauth";
}
export function setGrant(name, value) {
  config(name);
  const previous = grants;
  grants = { ...previous };
  if (value) grants[name] = value;
  else delete grants[name];
  try {
    onChange?.();
  } catch (error) {
    grants = previous;
    throw error;
  }
}
const options = () => ({ signal: AbortSignal.timeout(20000) });
async function register(as, callback) {
  const response = await oauth.dynamicClientRegistrationRequest(
    as,
    {
      redirect_uris: [callback],
      client_name: "SDM Social",
      grant_types: as.grant_types,
      response_types: ["code"],
      token_endpoint_auth_method: "none",
      scope: as.scope,
    },
    options(),
  );
  // Some implementations use 200 in place of the RFC 7591 creation status.
  const body = await oauth.processDynamicClientRegistrationResponse(
    response.status === 200
      ? new Response(response.body, { status: 201, headers: response.headers })
      : response,
  );
  if (
    body.token_endpoint_auth_method &&
    body.token_endpoint_auth_method !== "none"
  )
    invalid("This provider needs an API key.");
  return { client_id: body.client_id };
}
export async function startSignIn(name, session, origin) {
  const as = config(name);
  const url = new URL(origin);
  if (
    !session ||
    url.origin !== origin ||
    (url.protocol !== "https:" &&
      !(
        url.protocol === "http:" &&
        ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
      ))
  )
    invalid("Use a secure app address to connect.");
  const redirect = origin + "/api/auth/" + name + "/callback";
  const previous = grants[name];
  let client =
    previous?.redirect === redirect
      ? previous.client
      : registrations.get(redirect);
  if (!client) {
    if (!registering.has(redirect))
      registering.set(
        redirect,
        register(as, redirect).finally(() => registering.delete(redirect)),
      );
    client = await registering.get(redirect);
    registrations.set(redirect, client);
  }
  const state = oauth.generateRandomState(),
    verifier = oauth.generateRandomCodeVerifier();
  const params = new URLSearchParams({
    response_type: "code",
    client_id: client.client_id,
    redirect_uri: redirect,
    scope: as.scope,
    state,
    code_challenge: await oauth.calculatePKCECodeChallenge(verifier),
    code_challenge_method: "S256",
  });
  if (as.resource) params.set("resource", as.resource);
  for (const [key, record] of pending)
    if (
      record.expires <= Date.now() ||
      (record.session === session && record.name === name)
    )
      pending.delete(key);
  pending.set(state, {
    state,
    session,
    name,
    client,
    redirect,
    verifier,
    expires: Date.now() + 600000,
  });
  return as.authorization_endpoint + "?" + params.toString();
}
function tokenData(client, redirect, tokens, previous) {
  return {
    client,
    redirect,
    access_token: tokens.access_token,
    refresh_token: tokens.refresh_token || previous?.refresh_token,
    until: tokens.expires_in ? Date.now() + tokens.expires_in * 1000 : null,
  };
}
export async function finishSignIn(name, session, params) {
  const as = config(name);
  const record = pending.get(params.get("state"));
  if (
    !record ||
    record.session !== session ||
    record.name !== name ||
    record.expires <= Date.now()
  )
    invalid("Please restart sign-in.");
  pending.delete(record.state);
  const { client, redirect, verifier, state } = record;
  const result = oauth.validateAuthResponse(as, client, params, state);
  const response = await oauth.authorizationCodeGrantRequest(
    as,
    client,
    oauth.None(),
    result,
    redirect,
    verifier,
    {
      ...options(),
      additionalParameters: as.resource ? { resource: as.resource } : {},
    },
  );
  const tokens = await oauth.processAuthorizationCodeResponse(
    as,
    client,
    response,
  );
  return tokenData(client, redirect, tokens);
}
async function refresh(name, grant) {
  const as = config(name);
  try {
    const response = await oauth.refreshTokenGrantRequest(
      as,
      grant.client,
      oauth.None(),
      grant.refresh_token,
      options(),
    );
    const token = await oauth.processRefreshTokenResponse(
      as,
      grant.client,
      response,
    );
    if (grants[name] === grant)
      setGrant(name, tokenData(grant.client, grant.redirect, token, grant));
  } catch (e) {
    if (e.error === "invalid_grant" && grants[name] === grant)
      setGrant(name, { ...grant, expired: true });
    invalid("Sign in again from Settings to refresh this connection.");
  }
}
export async function credentials(name) {
  config(name);
  const grant = grants[name];
  if (!grant) return { token: apiKey(name), oauth: false };
  if (connectionMode(name) === "expired")
    invalid("Sign in again from Settings to refresh this connection.");
  if (grant.until && grant.until <= Date.now() + 60000 && grant.refresh_token) {
    if (!refreshing.has(name))
      refreshing.set(
        name,
        refresh(name, grant).finally(() => refreshing.delete(name)),
      );
    await refreshing.get(name);
  }
  return { token: grants[name]?.access_token, oauth: true };
}
export async function disconnect(name) {
  const as = config(name),
    grant = grants[name];
  if (grant && as.revocation_endpoint) {
    const response = await oauth.revocationRequest(
      as,
      grant.client,
      oauth.None(),
      grant.refresh_token || grant.access_token,
      options(),
    );
    await oauth.processRevocationResponse(response);
  }
  for (const [state, record] of pending)
    if (record.name === name) pending.delete(state);
  setGrant(name, null);
}
