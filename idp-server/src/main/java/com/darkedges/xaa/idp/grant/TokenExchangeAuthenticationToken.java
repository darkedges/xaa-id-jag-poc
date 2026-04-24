package com.darkedges.xaa.idp.grant;

import org.springframework.security.core.Authentication;
import org.springframework.security.oauth2.core.AuthorizationGrantType;

import java.util.Collections;

/**
 * Authentication token representing a pending (unauthenticated) or completed (authenticated)
 * OAuth 2.0 Token Exchange request for an ID-JAG.
 * <p>
 * Grant type: {@code urn:ietf:params:oauth:grant-type:token-exchange}
 * Requested token type: {@code urn:ietf:params:oauth:token-type:id-jag}
 */
public class TokenExchangeAuthenticationToken extends org.springframework.security.authentication.AbstractAuthenticationToken {

    public static final AuthorizationGrantType TOKEN_EXCHANGE_GRANT_TYPE =
            new AuthorizationGrantType("urn:ietf:params:oauth:grant-type:token-exchange");

    private final Authentication clientPrincipal;
    private final String subjectToken;
    private final String subjectTokenType;
    private final String requestedTokenType;
    private final String audience;
    private final String scope;
    private final String resource;

    /**
     * Constructs an unauthenticated token (produced by the converter).
     */
    public TokenExchangeAuthenticationToken(
            Authentication clientPrincipal,
            String subjectToken,
            String subjectTokenType,
            String requestedTokenType,
            String audience,
            String scope,
            String resource) {
        super(Collections.emptyList());
        this.clientPrincipal = clientPrincipal;
        this.subjectToken = subjectToken;
        this.subjectTokenType = subjectTokenType;
        this.requestedTokenType = requestedTokenType;
        this.audience = audience;
        this.scope = scope;
        this.resource = resource;
        setAuthenticated(false);
    }

    @Override
    public Object getCredentials() {
        return "";
    }

    @Override
    public Object getPrincipal() {
        return clientPrincipal;
    }

    public Authentication getClientPrincipal() {
        return clientPrincipal;
    }

    public String getSubjectToken() {
        return subjectToken;
    }

    public String getSubjectTokenType() {
        return subjectTokenType;
    }

    public String getRequestedTokenType() {
        return requestedTokenType;
    }

    public String getAudience() {
        return audience;
    }

    public String getScope() {
        return scope;
    }

    public String getResource() {
        return resource;
    }
}
