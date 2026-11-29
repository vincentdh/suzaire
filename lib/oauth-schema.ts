import { index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core"

import { session, user } from "./auth-schema.ts"

// Tables of the OAuth authorization server used by MCP clients (step 6):
// the Better Auth `jwt` plugin (`jwks`: access-token signing keys) and the
// `@better-auth/mcp` / `@better-auth/oauth-provider` plugin (clients, resources,
// tokens, consents). Kept apart from lib/schema.ts and lib/auth-schema.ts.
// Property names follow the plugins' schema: do not rename them.
// `string[]` and `json` fields are stored as JSON text by the Drizzle adapter;
// dates as integer milliseconds.

const ms = (name: string) => integer(name, { mode: "timestamp_ms" })
const bool = (name: string) => integer(name, { mode: "boolean" })

export const jwks = sqliteTable("jwks", {
  id: text("id").primaryKey(),
  publicKey: text("public_key").notNull(),
  privateKey: text("private_key").notNull(),
  createdAt: ms("created_at").notNull(),
  expiresAt: ms("expires_at"),
  alg: text("alg"),
  crv: text("crv"),
})

export const oauthClient = sqliteTable(
  "oauth_client",
  {
    id: text("id").primaryKey(),
    clientId: text("client_id").notNull().unique(),
    clientSecret: text("client_secret"),
    clientDiscoveryId: text("client_discovery_id"),
    disabled: bool("disabled").default(false),
    skipConsent: bool("skip_consent"),
    enableEndSession: bool("enable_end_session"),
    subjectType: text("subject_type"),
    scopes: text("scopes"),
    clientCredentialsScopes: text("client_credentials_scopes"),
    userId: text("user_id").references(() => user.id, { onDelete: "cascade" }),
    createdAt: ms("created_at"),
    updatedAt: ms("updated_at"),
    name: text("name"),
    uri: text("uri"),
    icon: text("icon"),
    contacts: text("contacts"),
    tos: text("tos"),
    policy: text("policy"),
    softwareId: text("software_id"),
    softwareVersion: text("software_version"),
    softwareStatement: text("software_statement"),
    redirectUris: text("redirect_uris").notNull(),
    postLogoutRedirectUris: text("post_logout_redirect_uris"),
    backchannelLogoutUri: text("backchannel_logout_uri"),
    backchannelLogoutSessionRequired: bool("backchannel_logout_session_required"),
    tokenEndpointAuthMethod: text("token_endpoint_auth_method"),
    applicationType: text("application_type"),
    jwks: text("jwks"),
    jwksUri: text("jwks_uri"),
    grantTypes: text("grant_types"),
    responseTypes: text("response_types"),
    requirePKCE: bool("require_pkce"),
    dpopBoundAccessTokens: bool("dpop_bound_access_tokens").default(false),
    referenceId: text("reference_id"),
    metadata: text("metadata"),
  },
  (t) => [index("oauth_client_user_id").on(t.userId)]
)

export const oauthResource = sqliteTable("oauth_resource", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull().unique(),
  name: text("name").notNull(),
  accessTokenTtl: integer("access_token_ttl"),
  refreshTokenTtl: integer("refresh_token_ttl"),
  signingAlgorithm: text("signing_algorithm"),
  signingKeyId: text("signing_key_id"),
  allowedScopes: text("allowed_scopes"),
  customClaims: text("custom_claims"),
  dpopBoundAccessTokensRequired: bool("dpop_bound_access_tokens_required").default(false),
  disabled: bool("disabled").default(false),
  createdAt: ms("created_at"),
  updatedAt: ms("updated_at"),
  policyVersion: integer("policy_version"),
  metadata: text("metadata"),
})

export const oauthClientResource = sqliteTable(
  "oauth_client_resource",
  {
    id: text("id").primaryKey(),
    clientId: text("client_id")
      .notNull()
      .references(() => oauthClient.clientId, { onDelete: "cascade" }),
    resourceId: text("resource_id")
      .notNull()
      .references(() => oauthResource.identifier, { onDelete: "cascade" }),
    metadata: text("metadata"),
    createdAt: ms("created_at"),
  },
  (t) => [
    uniqueIndex("oauth_client_resource_client_resource").on(t.clientId, t.resourceId),
    index("oauth_client_resource_resource_id").on(t.resourceId),
  ]
)

export const oauthRefreshToken = sqliteTable(
  "oauth_refresh_token",
  {
    id: text("id").primaryKey(),
    token: text("token").notNull().unique(),
    clientId: text("client_id")
      .notNull()
      .references(() => oauthClient.clientId, { onDelete: "cascade" }),
    sessionId: text("session_id").references(() => session.id, { onDelete: "set null" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    referenceId: text("reference_id"),
    authorizationCodeId: text("authorization_code_id"),
    resources: text("resources"),
    requestedUserInfoClaims: text("requested_user_info_claims"),
    expiresAt: ms("expires_at"),
    createdAt: ms("created_at"),
    revoked: ms("revoked"),
    rotatedAt: ms("rotated_at"),
    rotationReplayResponse: text("rotation_replay_response"),
    rotationReplayExpiresAt: ms("rotation_replay_expires_at"),
    authTime: ms("auth_time"),
    confirmation: text("confirmation"),
    scopes: text("scopes").notNull(),
  },
  (t) => [
    index("oauth_refresh_token_client_id").on(t.clientId),
    index("oauth_refresh_token_session_id").on(t.sessionId),
    index("oauth_refresh_token_user_id").on(t.userId),
    index("oauth_refresh_token_authorization_code_id").on(t.authorizationCodeId),
  ]
)

export const oauthAccessToken = sqliteTable(
  "oauth_access_token",
  {
    id: text("id").primaryKey(),
    token: text("token").unique(),
    clientId: text("client_id")
      .notNull()
      .references(() => oauthClient.clientId, { onDelete: "cascade" }),
    sessionId: text("session_id").references(() => session.id, { onDelete: "set null" }),
    userId: text("user_id").references(() => user.id, { onDelete: "cascade" }),
    referenceId: text("reference_id"),
    authorizationCodeId: text("authorization_code_id"),
    resources: text("resources"),
    requestedUserInfoClaims: text("requested_user_info_claims"),
    refreshId: text("refresh_id").references(() => oauthRefreshToken.id, { onDelete: "cascade" }),
    expiresAt: ms("expires_at"),
    createdAt: ms("created_at"),
    revoked: ms("revoked"),
    confirmation: text("confirmation"),
    scopes: text("scopes").notNull(),
  },
  (t) => [
    index("oauth_access_token_client_id").on(t.clientId),
    index("oauth_access_token_session_id").on(t.sessionId),
    index("oauth_access_token_user_id").on(t.userId),
    index("oauth_access_token_authorization_code_id").on(t.authorizationCodeId),
    index("oauth_access_token_refresh_id").on(t.refreshId),
  ]
)

export const oauthConsent = sqliteTable(
  "oauth_consent",
  {
    id: text("id").primaryKey(),
    clientId: text("client_id")
      .notNull()
      .references(() => oauthClient.clientId, { onDelete: "cascade" }),
    userId: text("user_id").references(() => user.id, { onDelete: "cascade" }),
    referenceId: text("reference_id"),
    resources: text("resources"),
    requestedUserInfoClaims: text("requested_user_info_claims"),
    scopes: text("scopes").notNull(),
    createdAt: ms("created_at"),
    updatedAt: ms("updated_at"),
  },
  (t) => [
    index("oauth_consent_client_id").on(t.clientId),
    index("oauth_consent_user_id").on(t.userId),
  ]
)

export const oauthClientAssertion = sqliteTable("oauth_client_assertion", {
  id: text("id").primaryKey(),
  expiresAt: ms("expires_at").notNull(),
})
