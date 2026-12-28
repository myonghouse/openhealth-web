import { config } from "./config";
import * as oauth from "oauth4webapi";
import { locale } from "@/i18n";

const transactionKey = "openhealth.oauth.transaction";
const mode = config.mode || "oidc";
const issuer = new URL(config.issuer ?? "");
const client: oauth.Client = {
  client_id: config.clientId?.trim() ?? "",
};
const oidc = mode === "oidc";
const scope = (config.scope ?? (oidc ? "openid profile" : "")).trim();
const redirect = location.origin + location.pathname;

function endpoint(value?: string) {
  if (!value) throw Error("Missing endpoint");
  const url = new URL(value);
  if (url.protocol !== "https:" || url.username || url.password || url.hash)
    throw Error("Invalid endpoint");
  return url;
}
endpoint(issuer.href);
if (
  !isSecureContext ||
  issuer.search ||
  !client.client_id ||
  (!oidc && mode !== "oauth2") ||
  oidc !== scope.split(/\s+/).includes("openid")
)
  throw Error("Invalid public client");

const options = () => ({ signal: AbortSignal.timeout(15000) });
async function discover() {
  const response = await oauth.discoveryRequest(issuer, {
    ...options(),
    algorithm: oidc ? "oidc" : "oauth2",
  });
  const server = await oauth.processDiscoveryResponse(issuer, response);
  endpoint(server.authorization_endpoint);
  endpoint(server.token_endpoint);
  if (oidc) endpoint(server.jwks_uri);
  return server;
}
type Transaction = {
  state: string;
  verifier: string;
  nonce: string;
  created: number;
  route: string;
  issuer: string;
  client: string;
  redirect: string;
  mode: string;
  remember: boolean;
};
export async function authorize(remember: boolean) {
  const server = await discover();
  const tx: Transaction = {
    state: oauth.generateRandomState(),
    verifier: oauth.generateRandomCodeVerifier(),
    nonce: oauth.generateRandomNonce(),
    created: Date.now(),
    route: ["#imaging", "#anatomy", "#emr", "#clinical", "#my-records"].includes(location.hash)
      ? location.hash
      : "",
    issuer: issuer.href,
    client: client.client_id,
    redirect,
    mode,
    remember,
  };
  const url = endpoint(server.authorization_endpoint);
  const parameters = {
    client_id: client.client_id,
    redirect_uri: redirect,
    response_type: "code",
    state: tx.state,
    code_challenge: await oauth.calculatePKCECodeChallenge(tx.verifier),
    code_challenge_method: "S256",
    ...(scope ? { scope } : {}),
    ...(oidc ? { nonce: tx.nonce, ui_locales: locale() } : {}),
  };
  for (const [key, value] of Object.entries(parameters))
    url.searchParams.set(key, value);
  sessionStorage.setItem(transactionKey, JSON.stringify(tx));
  location.assign(url);
}
export type Grant = {
  server: oauth.AuthorizationServer;
  access: string;
  scope: string;
  refresh?: string;
  expires: number;
  subject?: string;
};
async function verified(
  server: oauth.AuthorizationServer,
  response: Response,
  tokens: oauth.TokenEndpointResponse,
  prior?: Grant,
): Promise<Grant> {
  const ttl = tokens.expires_in;
  if (
    tokens.token_type !== "bearer" ||
    !tokens.access_token ||
    !ttl ||
    !Number.isFinite(ttl) ||
    ttl <= 0
  )
    throw Error("Expected expiring Bearer token");
  let subject = prior?.subject;
  if (oidc && tokens.id_token) {
    await oauth.validateApplicationLevelSignature(server, response, options());
    const claims = oauth.getValidatedIdTokenClaims(tokens);
    if (
      !claims?.sub ||
      (claims.azp !== undefined && claims.azp !== client.client_id) ||
      (subject && claims.sub !== subject)
    )
      throw Error("Invalid subject");
    subject = claims.sub;
  }
  if (oidc && !subject) throw Error("Missing ID token");
  return {
    server,
    access: tokens.access_token,
    scope: tokens.scope ?? prior?.scope ?? scope,
    refresh: tokens.refresh_token ?? prior?.refresh,
    expires: Date.now() + ttl * 1000,
    subject,
  };
}
export async function exchange(params: URLSearchParams) {
  const raw = sessionStorage.getItem(transactionKey);
  sessionStorage.removeItem(transactionKey);
  if (!raw) throw Error("Missing transaction");
  const tx: Transaction = JSON.parse(raw);
  if (
    !tx.state ||
    !tx.verifier ||
    !tx.nonce ||
    tx.mode !== mode ||
    tx.client !== client.client_id ||
    tx.issuer !== issuer.href ||
    tx.redirect !== redirect ||
    !Number.isFinite(tx.created) ||
    tx.created > Date.now() ||
    Date.now() - tx.created > 600000
  )
    throw Error("Invalid transaction");
  const server = await discover();
  const code = oauth.validateAuthResponse(server, client, params, tx.state);
  const response = await oauth.authorizationCodeGrantRequest(
    server,
    client,
    oauth.None(),
    code,
    redirect,
    tx.verifier,
    options(),
  );
  const tokens = await oauth.processAuthorizationCodeResponse(
    server,
    client,
    response,
    oidc ? { expectedNonce: tx.nonce, requireIdToken: true } : {},
  );
  const grant = await verified(server, response, tokens);
  if (
    tx.route === "#my-records" ||
    tx.route === "#clinical" ||
    tx.route === "#emr" ||
    tx.route === "#imaging" ||
    tx.route === "#anatomy"
  )
    history.replaceState(null, "", redirect + tx.route);
  return { grant, remember: tx.remember === true };
}
export async function resume(
  prior: Pick<Grant, "refresh" | "subject" | "scope">,
) {
  if (oidc && !prior.subject) throw Error("Missing subject");
  return renew({ ...prior, server: await discover(), access: "", expires: 0 });
}
export async function renew(prior: Grant) {
  if (!prior.refresh) throw Error("Missing refresh token");
  const response = await oauth.refreshTokenGrantRequest(
    prior.server,
    client,
    oauth.None(),
    prior.refresh,
    options(),
  );
  const tokens = await oauth.processRefreshTokenResponse(
    prior.server,
    client,
    response,
  );
  return verified(prior.server, response, tokens, prior);
}
export function endSession(server: oauth.AuthorizationServer) {
  if (!oidc || !server.end_session_endpoint) return;
  const url = endpoint(server.end_session_endpoint);
  url.searchParams.set("client_id", client.client_id);
  url.searchParams.set("post_logout_redirect_uri", redirect);
  location.assign(url);
}
