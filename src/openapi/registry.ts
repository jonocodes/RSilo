export interface OperationParameter {
  name: string;
  in: 'query' | 'header' | 'cookie';
  required?: boolean;
  description?: string;
  schema?: Record<string, unknown>;
}

export interface OperationMeta {
  summary: string;
  tags: string[];
  description?: string;
  security?: Array<Record<string, string[]>>;
  parameters?: OperationParameter[];
  responses?: Record<string, { description: string }>;
}

export const BEARER = [{ bearerAuth: [] }];
export const ACCESS = [{ cloudflareAccess: [] }];

const ACCOUNT_RESOURCE = 'acct:<ACCOUNT_USERNAME>@<host>, or http(s)://<host> with or without a trailing slash, '
  + 'where <host> is the public host (PUBLIC_BASE_URL\'s, or the request\'s own when unset; including a non-default port; acct: may omit it). Case-insensitive.';

const FROM_PUBLIC_ORIGIN = 'built from the public origin: PUBLIC_BASE_URL, or the request\'s own origin when unset';

/**
 * Metadata keyed by "METHOD /normalized/path". The spec's paths and methods are
 * derived from `app.routes`; this registry only supplies the human-facing
 * detail. `test/openapi.test.ts` fails if a route lacks an entry here, or if an
 * entry here matches no route — that is what keeps the docs honest.
 */
export const ROUTE_METADATA: Record<string, OperationMeta> = {
  'GET /': {
    summary: 'Landing page',
    tags: ['Meta'],
    description: 'Small HTML page describing the server.',
  },
  'GET /health': {
    summary: 'Liveness check',
    tags: ['Meta'],
    description: 'Also reports what is running: `version` (the release), `commit` (short SHA the deploy was built from, '
      + 'or null) and `deployedAt` (when this Worker Version was uploaded, or null).',
  },

  'GET /.well-known/host-meta': {
    summary: 'host-meta XRD document',
    tags: ['WebFinger'],
    description: `Legacy host-meta discovery, pointing at the JRD endpoint, ${FROM_PUBLIC_ORIGIN}.`,
  },
  'GET /.well-known/webfinger': {
    summary: 'WebFinger discovery',
    tags: ['WebFinger'],
    description: `Resolves the Account to its storage root and consent URL, ${FROM_PUBLIC_ORIGIN}. `
      + 'Without a resource, returns the lrdd template.',
    parameters: [{ name: 'resource', in: 'query', required: false, schema: { type: 'string' }, description: ACCOUNT_RESOURCE }],
    responses: {
      '200': { description: 'JRD for the Account.' },
      '404': { description: 'The resource is not the Account.' },
    },
  },
  'GET /webfinger/jrd': {
    summary: 'JRD discovery',
    tags: ['WebFinger'],
    parameters: [{ name: 'resource', in: 'query', required: true, schema: { type: 'string' }, description: ACCOUNT_RESOURCE }],
    responses: {
      '200': { description: 'JRD for the Account.' },
      '404': { description: 'The resource is not the Account.' },
    },
  },
  'GET /webfinger/xrd': {
    summary: 'XRD discovery',
    tags: ['WebFinger'],
    parameters: [{ name: 'resource', in: 'query', required: false, schema: { type: 'string' }, description: ACCOUNT_RESOURCE }],
    responses: {
      '200': { description: 'XRD for the Account.' },
      '404': { description: 'The resource is not the Account.' },
    },
  },

  'GET /oauth/{user}': {
    summary: 'OAuth discovery document',
    tags: ['OAuth'],
    description: `Advertises the auth and token endpoints plus supported scopes, ${FROM_PUBLIC_ORIGIN}. `
      + '404 unless {user} is ACCOUNT_USERNAME.',
  },
  'GET /oauth/{user}/authorize': {
    summary: 'Legacy consent URL (redirect)',
    tags: ['OAuth'],
    description: 'Redirects to /account/oauth/authorize on the public origin (PUBLIC_BASE_URL, or the request\'s own) with the query string unchanged, '
      + 'for apps that cached the old discovery result.',
    responses: {
      '302': { description: 'To the consent page under /account.' },
      '404': { description: '{user} is not ACCOUNT_USERNAME.' },
    },
  },
  'POST /oauth/{user}/authorize': {
    summary: 'Legacy consent URL (no longer accepts submissions)',
    tags: ['OAuth'],
    responses: {
      '405': { description: 'Consent is submitted at /account/oauth/authorize.' },
      '404': { description: '{user} is not ACCOUNT_USERNAME.' },
    },
  },
  'POST /oauth/{user}/token': {
    summary: 'Exchange code or refresh token',
    tags: ['OAuth'],
    description: 'Supports grant_type=authorization_code (with the PKCE code_verifier) and grant_type=refresh_token. Access tokens last 1 hour, refresh tokens 30 days. Refresh tokens rotate on every use; a superseded one is invalid_grant. Tokens are issued for the Account only.',
    responses: {
      '200': { description: 'Access token (and refresh token).' },
      '400': { description: 'invalid_request (including a body that is not a form-encoded or JSON object), invalid_grant, or unsupported_grant_type.' },
      '404': { description: '{user} is not ACCOUNT_USERNAME.' },
      '429': { description: 'Too many token requests from this IP (20 per minute, counting every request).' },
      '503': { description: 'Instance not configured, no database, or rate limiting unavailable.' },
    },
  },

  'GET /storage/{username}/public': {
    summary: 'Redirect to the public folder',
    tags: ['Public files'],
    responses: { '301': { description: 'Redirect to /storage/{username}/public/.' } },
  },
  'GET /storage/{username}/public/{path}': {
    summary: 'Read a public file',
    tags: ['Public files'],
    description: 'No authentication required for files under the public/ folder. Supports If-None-Match. '
      + 'Reads without a valid token for the Account are rate limited per IP; the Account\'s own apps are not.',
    responses: {
      '200': { description: 'File body.' },
      '304': { description: 'Not modified (If-None-Match), with the ETag.' },
      '400': { description: 'Invalid path.' },
      '401': { description: 'A public folder listing without a token (listings need the module\'s read scope).' },
      '404': { description: 'Not found.' },
      '429': { description: 'Too many reads without the Account\'s token from this IP (300 per minute).' },
      '503': { description: 'Instance not configured, or rate limiting unavailable.' },
    },
  },
  'GET /storage/{username}/{path}': {
    summary: 'Get a file or folder listing',
    tags: ['Storage'],
    description: 'Paths ending in / return a folder listing. Supports If-None-Match.',
    security: BEARER,
    responses: {
      '200': { description: 'File body, or a folder listing.' },
      '304': { description: 'Not modified (If-None-Match), with the ETag.' },
      '400': { description: 'Invalid path.' },
      '401': { description: 'Missing or invalid token.' },
      '403': { description: 'The token\'s scope does not cover the path.' },
      '404': { description: 'Not found.' },
      '429': { description: 'Too many failed authentications from this IP.' },
      '503': { description: 'Instance not configured, or rate limiting unavailable.' },
    },
  },
  'PUT /storage/{username}/{path}': {
    summary: 'Create or update a file',
    tags: ['Storage'],
    description: 'Supports If-Match (an ETag, or *) and If-None-Match: *, checked atomically on R2 '
      + '(on S3 with a HEAD just before the write).',
    security: BEARER,
    responses: {
      '200': { description: 'Replaced, with the new ETag.' },
      '201': { description: 'Created, with the new ETag.' },
      '400': { description: 'Invalid path, a folder path, or a Content-Range header.' },
      '401': { description: 'Missing or invalid token.' },
      '403': { description: 'The token\'s scope does not allow writing the path.' },
      '409': { description: 'A folder on the path is an existing document, or the path is an existing folder.' },
      '412': { description: 'Precondition failed (If-Match or If-None-Match).' },
      '413': { description: 'Larger than MAX_OBJECT_SIZE_BYTES.' },
      '414': { description: 'The path is too long for the offline server\'s filesystem.' },
      '429': { description: 'Too many failed authentications from this IP.' },
      '503': { description: 'Instance not configured, usage could not be recorded, or the document kept changing during the write.' },
      '507': { description: 'The write would exceed the Account\'s storage quota.' },
    },
  },
  'DELETE /storage/{username}/{path}': {
    summary: 'Delete a file',
    tags: ['Storage'],
    description: 'Supports If-Match.',
    security: BEARER,
    responses: {
      '200': { description: 'Deleted, with the deleted document\'s ETag.' },
      '400': { description: 'Invalid path, or a folder path.' },
      '401': { description: 'Missing or invalid token.' },
      '403': { description: 'The token\'s scope does not allow writing the path.' },
      '404': { description: 'Not found.' },
      '412': { description: 'Precondition failed (If-Match).' },
      '429': { description: 'Too many failed authentications from this IP.' },
      '503': { description: 'Instance not configured, usage could not be recorded, or the document kept changing during the delete.' },
    },
  },
  'HEAD /storage/{username}/{path}': {
    summary: 'Get file metadata only',
    tags: ['Storage'],
    description: 'Answered from object metadata; the body is never fetched.',
    security: BEARER,
    responses: {
      '200': { description: 'Headers only.' },
      '304': { description: 'Not modified (If-None-Match), with the ETag.' },
      '401': { description: 'Missing or invalid token.' },
      '403': { description: 'The token\'s scope does not cover the path.' },
      '404': { description: 'Not found.' },
      '429': { description: 'Too many failed authentications, or public-document reads without the Account\'s token, from this IP.' },
    },
  },

  'GET /account': {
    summary: 'Dashboard',
    tags: ['Account'],
    security: ACCESS,
    description: 'Storage address, quota usage and setting, apps with access, and sign-out. '
      + 'Shows a finish-setup page (503) until OWNER_EMAIL is set and Cloudflare Access is in place '
      + '(storage, discovery and the token endpoint do not wait for either), '
      + 'and a 403 page for a signed-in identity other than OWNER_EMAIL.',
  },
  'GET /account/client.js': {
    summary: 'Account UI script',
    tags: ['Account'],
    security: ACCESS,
  },
  'POST /account/setup-access': {
    summary: 'Set up Cloudflare Access from the finish-setup page',
    tags: ['Account'],
    description: 'Form field token: a Cloudflare API token that may edit Access. Acts only while Cloudflare Access is the one '
      + 'thing missing in front of /account, on the public host (otherwise redirects to /account): creates or fixes the self-hosted Access app for '
      + '<host>/account with an Allow policy for OWNER_EMAIL. The token is used once and never stored. Same-origin only, '
      + 'and rate-limited per IP.',
    responses: {
      '200': { description: 'HTML page: Access is on, or what to do next (set up Zero Trust, check a shared policy).' },
      '303': { description: 'Access is already in front of /account, or another setting is missing: to /account.' },
      '400': { description: 'HTML page: no token, the token was refused, or it reaches more than one account.' },
      '403': { description: 'Cross-site request.' },
      '429': { description: 'Rate limit exceeded.' },
      '502': { description: 'HTML page: the Cloudflare API failed.' },
    },
  },
  'POST /account/quota': {
    summary: 'Set the storage quota',
    tags: ['Account'],
    security: ACCESS,
    description: 'Form field quota_gb. Lowering it below current usage is allowed and blocks further writes.',
    responses: {
      '302': { description: 'Back to the dashboard.' },
      '400': { description: 'quota_gb is not a number of GB, 0 or more.' },
      '403': { description: 'Cross-site request.' },
    },
  },
  'POST /account/apps/revoke': {
    summary: 'Revoke an app',
    tags: ['Account'],
    security: ACCESS,
    description: 'Form field client_id. Deletes all of the client\'s tokens and pending codes, and its client record.',
    responses: {
      '302': { description: 'Back to the dashboard.' },
      '403': { description: 'Cross-site request.' },
    },
  },
  'GET /account/oauth/authorize': {
    summary: 'OAuth consent page',
    tags: ['OAuth'],
    security: ACCESS,
    description: 'Shows the requesting app\'s origin host, the requested Modules and the redirect target, '
      + 'for the Account. Rendered entirely from the query string, so it can be reloaded to retry. '
      + 'Advertised by WebFinger and /oauth/{user}.',
    parameters: [
      { name: 'client_id', in: 'query', required: true, schema: { type: 'string' }, description: 'The app\'s https URL (http only on localhost, *.localhost, 127.0.0.1 or [::1]). Clients are not pre-registered.' },
      { name: 'redirect_uri', in: 'query', required: true, schema: { type: 'string' }, description: 'An https URL (http only on a loopback host) on the same origin as client_id.' },
      { name: 'response_type', in: 'query', required: true, schema: { type: 'string', enum: ['code', 'token'] } },
      { name: 'scope', in: 'query', required: false, schema: { type: 'string' }, description: 'Space-separated <module>:r or <module>:rw scopes, e.g. documents:rw; *:r or *:rw for all of storage. Defaults to documents:rw.' },
      { name: 'state', in: 'query', required: false, schema: { type: 'string' } },
      { name: 'code_challenge', in: 'query', required: false, schema: { type: 'string' }, description: 'PKCE (RFC 7636): base64url SHA-256 of the code_verifier, 43 characters. Required for response_type=code; ignored for token.' },
      { name: 'code_challenge_method', in: 'query', required: false, schema: { type: 'string', enum: ['S256'] }, description: 'Required with code_challenge. plain is refused.' },
    ],
    responses: {
      '200': { description: 'The consent page.' },
      '302': { description: 'Back to the redirect_uri with error=invalid_scope when the scope is malformed.' },
      '400': { description: 'Invalid request, including a redirect_uri origin other than the client_id origin. Never redirects.' },
      '403': { description: 'A signed-in identity other than OWNER_EMAIL.' },
    },
  },
  'POST /account/oauth/authorize': {
    summary: 'Approve or deny an app',
    tags: ['OAuth'],
    security: ACCESS,
    description: 'Form fields: action (approve or deny) plus the request parameters. Approving with response_type=token '
      + 'redirects with the access token in the fragment; with code, with a code for /oauth/{user}/token. '
      + 'Deny redirects with error=access_denied, a malformed scope with error=invalid_scope.',
    responses: {
      '302': { description: 'Back to the app\'s redirect_uri.' },
      '503': { description: 'No database is bound, so nothing can be issued.' },
      '400': { description: 'Invalid request, including a redirect_uri origin other than the client_id origin. Never redirects.' },
      '403': { description: 'Cross-site request, or an identity other than OWNER_EMAIL.' },
    },
  },
  'GET /account/tokens': {
    summary: 'Redirect to the dashboard',
    tags: ['Account'],
    responses: { '302': { description: 'App authorizations are listed on /account.' } },
  },
  'GET /account/browse': {
    summary: 'Browse the storage root',
    tags: ['Account'],
    security: ACCESS,
  },
  'GET /account/browse/{path}': {
    summary: 'Browse a folder',
    tags: ['Account'],
    security: ACCESS,
  },
  'GET /account/download/{path}': {
    summary: 'Download a file',
    tags: ['Account'],
    security: ACCESS,
  },
  'GET /account/view/{path}': {
    summary: 'View a text file',
    tags: ['Account'],
    security: ACCESS,
  },
  'POST /account/save/{path}': {
    summary: 'Save edits to a text file',
    tags: ['Account'],
    security: ACCESS,
    responses: {
      '204': { description: 'Saved.' },
      '400': { description: 'Invalid path.' },
      '409': { description: 'The path clashes with an existing document or folder.' },
      '413': { description: 'Larger than MAX_OBJECT_SIZE_BYTES.' },
      '414': { description: 'The path is too long for the offline server\'s filesystem.' },
      '507': { description: 'Over the storage quota.' },
    },
  },
  'POST /account/upload/{path}': {
    summary: 'Upload files to a folder',
    tags: ['Account'],
    security: ACCESS,
    responses: {
      '302': { description: 'Back to the folder.' },
      '400': { description: 'Invalid path or file name.' },
      '409': { description: 'A file\'s path clashes with an existing document or folder.' },
      '413': { description: 'A file is larger than MAX_OBJECT_SIZE_BYTES.' },
      '414': { description: 'A file\'s path is too long for the offline server\'s filesystem.' },
      '507': { description: 'Over the storage quota.' },
    },
  },
  'POST /account/delete/{path}': {
    summary: 'Delete a file',
    tags: ['Account'],
    security: ACCESS,
  },

  'GET /admin': {
    summary: 'Redirect to /account',
    tags: ['Account'],
    responses: { '301': { description: 'The admin console was merged into /account.' } },
  },
  'GET /admin/{path}': {
    summary: 'Redirect to /account',
    tags: ['Account'],
    responses: { '301': { description: 'The admin console was merged into /account.' } },
  },

  'GET /debug/token': {
    summary: 'Introspect a storage token',
    tags: ['Debug'],
    parameters: [{ name: 'token', in: 'query', required: true, schema: { type: 'string' } }],
    description: 'Returns whoami and scopes. Secret values are never returned.',
  },
  'POST /debug/token': {
    summary: 'Introspect a token (body)',
    tags: ['Debug'],
  },
  'GET /debug/storage': {
    summary: 'Actual storage vs DB counter',
    tags: ['Debug'],
    description: 'Recomputes the Account\'s usage by listing objects (an R2 Class A operation); call on demand, not on a timer.',
  },
  'GET /debug/health/deep': {
    summary: 'Live round-trip check of each binding',
    tags: ['Debug'],
  },
  'GET /debug/env': {
    summary: 'Redacted runtime, bindings and config',
    tags: ['Debug'],
  },
  'GET /debug/oauth': {
    summary: 'OAuth clients, tokens and pending codes',
    tags: ['Debug'],
  },
  'GET /debug/echo': {
    summary: 'Echo a request; parse a storage path scope',
    tags: ['Debug'],
    parameters: [{ name: 'path', in: 'query', required: false, schema: { type: 'string' } }],
  },
  'POST /debug/echo': {
    summary: 'Echo a request body',
    tags: ['Debug'],
  },
};
