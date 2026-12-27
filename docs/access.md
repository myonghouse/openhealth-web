# Languages and sign-in

The language control in the header and on the sign-in screen switches between 한국어 and English. The browser's first supported language is used initially, with Korean as fallback. An explicit choice is saved under `openhealth.language` if local storage is available. Patients, search input, study position, marks and model state stay mounted during a switch. Original FHIR and DICOM text, names in the atlas and saved mark labels retain their source languages. See the [English workstation](workstation-en.png).

The Korean source phrases are the keys in the [English catalog](../src/i18n/en.json). Translate display labels with `tr`, keep saved values and routing keys stable, and use `useLocale` in memoized components that display translations.

## Deployment modes

A build on a non-loopback host requires HTTPS and an explicit sign-in configuration. The public GitHub Pages demo is compiled separately with synthetic charts and disabled FHIR and PACS transport. Loopback development defaults to the same-origin proxy when no settings are present.

For the release ZIP, edit the existing `openhealth-auth` JSON block in `index.html` before serving it. Replace these public example values with the ones from the identity provider. Never put client secrets, refresh tokens or patient information in this file.

```html
<script id="openhealth-auth" type="application/json">
{
  "mode": "oidc",
  "issuer": "https://sso.example.org/realms/openhealth",
  "clientId": "openhealth-web",
  "scope": "openid profile health.read imaging.read",
  "fhirRead": "health.read",
  "dicomRead": "imaging.read",
  "dicomWrite": "imaging.write"
}
</script>
```

The example grants read access only. Each configured operation requires all its space-separated scopes. The client reads the OAuth token response scope, using the requested scope if the provider omitted it. For provider mode, DICOM upload stays off unless a write scope is explicitly configured and granted. A change in granted scopes discards the previous workspace.

For cookie sessions, set the JSON block to `{"mode":"gateway"}` only behind an authenticated reverse proxy. It must handle login, session expiry, sign-out, request authorization and CSRF protection for writes. Never expose an unguarded FHIR server through this mode. Build-time settings take precedence over the entire JSON block.

### Keycloak and other OpenID Connect providers

Use a public browser client with the authorization code flow and PKCE S256. For example, with the site at `https://health.example.org/` and the realm named `openhealth`, add the following public values to the build environment or an ignored `.env.local` file.

```dotenv
VITE_AUTH_MODE=oidc
VITE_AUTH_ISSUER=https://sso.example.org/realms/openhealth
VITE_AUTH_CLIENT_ID=openhealth-web
VITE_AUTH_SCOPE=openid profile health.read imaging.read
VITE_FHIR_READ_SCOPE=health.read
VITE_DICOM_READ_SCOPE=imaging.read
VITE_DICOM_WRITE_SCOPE=imaging.write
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
- By default tokens stay in memory. **Keep me signed in on this device** opts into a maximum of 30 days on a personal browser profile. A shorter provider lifetime takes precedence. The provider must allow refresh tokens and should rotate them. When no refresh token is issued or persistent storage is unavailable, the login remains limited to the current tab.
- The client stores an AES-GCM encrypted refresh credential in `localStorage` under `openhealth.oauth.v1`. It includes the subject, granted scopes and the original deadline. A non-exportable Web Crypto key stays in IndexedDB. The access token remains in memory. A reload requires a successful refresh. Web Locks serialize refresh requests across tabs. A sign-out or current-token 401 removes the saved session. An HTTP 403 denies the affected operation. OAuth-only sign-out clears the local session. OIDC also uses the provider end-session endpoint when available.
- Use a dedicated origin, restrict scripts, and avoid this option on shared terminals. Code executing on the origin can still use the browser key. Encryption at rest does not prevent that. For shared installations prefer a backend session with secure HttpOnly cookies. See the [OWASP storage guidance](https://cheatsheetseries.owasp.org/cheatsheets/HTML5_Security_Cheat_Sheet.html#local-storage).
- FHIR and DICOMweb use same-origin paths. Bearer requests omit cookies. The server must validate issuer, audience, expiry, scopes, and authorization to each person or study for every page. Client-side controls alone cannot enforce access. Avoid logging query strings, grants, or responses.
- Test the default build with `npm test`, then run `npm run test:auth` with the generated WASM modules available. The second command builds isolated test clients for both modes and intercepts synthetic provider and API requests in Chromium. It does not contact a real realm, patient API or PACS.
