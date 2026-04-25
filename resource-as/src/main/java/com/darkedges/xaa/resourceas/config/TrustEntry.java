package com.darkedges.xaa.resourceas.config;

/**
 * A single trusted IDP entry: the issuer URI that appears in the 'iss' claim of incoming
 * ID-JAG assertions, and the JWKS URI used to verify their signatures.
 */
public class TrustEntry {

    private final String issuer;
    private final String jwksUri;

    public TrustEntry(String issuer, String jwksUri) {
        this.issuer = issuer;
        this.jwksUri = jwksUri;
    }

    public String getIssuer() {
        return issuer;
    }

    public String getJwksUri() {
        return jwksUri;
    }
}
