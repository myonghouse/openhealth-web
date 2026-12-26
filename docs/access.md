# Languages and sign-in

The language control in the header and on the sign-in screen switches between 한국어 and English. The browser's first supported language is used initially, with Korean as fallback. An explicit choice is saved under `openhealth.language` if local storage is available. Patients, search input, study position, marks and model state stay mounted during a switch. Original FHIR and DICOM text, names in the atlas and saved mark labels retain their source languages. See the [English workstation](workstation-en.png).

The Korean source phrases are the keys in the [English catalog](../src/i18n/en.json). Translate display labels with `tr`, keep saved values and routing keys stable, and use `useLocale` in memoized components that display translations.

## Deployment modes

Leaving all four `VITE_AUTH_*` settings **unset** preserves the original same-origin session and cookie behavior. In this mode the web client has no login gate. Supplying any of the four settings enables the gate for every route, including local examples. Incomplete configuration does not fall back to cookie mode. Each build uses one provider. Configure an identity broker such as Keycloak for users to choose among upstream providers.

### Keycloak and other OpenID Connect providers

Use a public browser client with the authorization code flow and PKCE S256. For example, with the site at `https://health.example.org/` and the realm named `openhealth`, add the following public values to the build environment or an ignored `.env.local` file.

```dotenv
VITE_AUTH_MODE=oidc
VITE_AUTH_ISSUER=https://sso.example.org/realms/openhealth
VITE_AUTH_CLIENT_ID=openhealth-web
VITE_AUTH_SCOPE=openid profile
```

1. In Keycloak create an OpenID Connect client with client authentication off, standard flow on and PKCE method S256. Disable implicit flow and direct access grants. Do not create a browser client secret.
2. Register the exact redirect URI and post-logout redirect URI `https://health.example.org/`. Set Web Origins to `https://health.example.org`. The callback uses the current origin and path without a query or hash. For local development, register the actual localhost origin and port separately.
3. Configure the API audiences and grant only the required permissions. The example scopes alone do not authorize access to clinical records. Permit the web origin to read discovery, JWKS and token responses. Use HTTPS for the issuer and endpoints.
4. Run `npm run build` and serve the resulting `dist/` at the registered site. Rebuild when changing configuration. Choose **Sign in with SSO** to start a top-level redirect. An existing provider session may allow sign-in without another password prompt.

The OIDC path verifies issuer, client audience, nonce and ID token signature via the provider's signing keys. See [Keycloak client setup](https://www.keycloak.org/securing-apps/javascript-adapter) and [OAuth security best current practice](https://www.rfc-editor.org/rfc/rfc9700.html).

### OAuth 2.0 access only

Use `VITE_AUTH_MODE=oauth2` with the provider's issuer and public client ID. Set `VITE_AUTH_SCOPE` to its API scopes, excluding `openid`. The provider needs [authorization server metadata](https://www.rfc-editor.org/rfc/rfc8414.html), code flow with PKCE S256, browser token exchange and expiring Bearer tokens with `expires_in`. This mode authorizes API access without establishing an OIDC identity. Providers requiring a confidential client need a server-side exchange or broker.

## Session behavior

- The callback validates a single-use state, with a ten-minute transaction lifetime. A tab-scoped record holds the PKCE verifier, state, nonce, configuration identifiers and a known route until the callback. Query parameters are removed before token exchange. Suppress query strings in proxy and application access logs.
- Access and refresh tokens stay in memory. Reloading requires another sign-in. On supported providers the client refreshes before expiry. Failed refresh, expiry or a current-token HTTP 401 closes the protected UI and its workers. Save annotations before leaving. Sign-out clears this tab and uses the OIDC end-session endpoint when available. OAuth-only logout is local. Other open tabs have independent sessions.
- Only the same-origin FHIR Patient and DICOMweb requests use the Bearer token. They omit cookies in this mode. Both APIs must accept that grant. Configure the gateway to validate issuer, audience, expiry, scopes and access to the requested person or study on **every** request. The client does not configure a server, protect static files or change backend authorization.
- Test the default build with `npm test`, then run `npm run test:auth` with the generated WASM modules available. The second command builds isolated test clients for both modes and intercepts synthetic provider and API requests in Chromium. It does not contact a real realm, patient API or PACS.
