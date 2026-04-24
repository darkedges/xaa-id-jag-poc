package com.darkedges.xaa.resourceas.grant;

import org.springframework.security.core.Authentication;
import org.springframework.security.oauth2.core.AuthorizationGrantType;

import java.util.Collections;

/**
 * Authentication token representing a JWT Authorization Grant request
 * ({@code urn:ietf:params:oauth:grant-type:jwt-bearer}) carrying an ID-JAG assertion.
 */
public class JwtBearerGrantAuthenticationToken
        extends org.springframework.security.authentication.AbstractAuthenticationToken {

    public static final AuthorizationGrantType JWT_BEARER_GRANT_TYPE =
            new AuthorizationGrantType("urn:ietf:params:oauth:grant-type:jwt-bearer");

    private final Authentication clientPrincipal;
    private final String assertion;

    public JwtBearerGrantAuthenticationToken(Authentication clientPrincipal, String assertion) {
        super(Collections.emptyList());
        this.clientPrincipal = clientPrincipal;
        this.assertion = assertion;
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

    public String getAssertion() {
        return assertion;
    }
}
