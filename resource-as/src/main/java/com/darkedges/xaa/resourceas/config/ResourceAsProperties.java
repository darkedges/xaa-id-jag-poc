package com.darkedges.xaa.resourceas.config;

import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * Configuration properties for the Resource Authorization Server.
 */
@ConfigurationProperties(prefix = "resource-as")
public class ResourceAsProperties {

    /** This server's issuer URI - embedded in the 'iss' of every issued access token. */
    private String issuer;

    /** Issuer URI of the trusted IDP - validated against the 'iss' claim of incoming ID-JAGs. */
    private String trustedIdpIssuer;

    /** JWKS URI of the trusted IDP - used to verify ID-JAG signatures. */
    private String trustedIdpJwksUri;

    /** File path where the trust registry is persisted across restarts. */
    private String trustStoreFile;

    public String getIssuer() {
        return issuer;
    }

    public void setIssuer(String issuer) {
        this.issuer = issuer;
    }

    public String getTrustedIdpIssuer() {
        return trustedIdpIssuer;
    }

    public void setTrustedIdpIssuer(String trustedIdpIssuer) {
        this.trustedIdpIssuer = trustedIdpIssuer;
    }

    public String getTrustedIdpJwksUri() {
        return trustedIdpJwksUri;
    }

    public void setTrustedIdpJwksUri(String trustedIdpJwksUri) {
        this.trustedIdpJwksUri = trustedIdpJwksUri;
    }

    public String getTrustStoreFile() {
        return trustStoreFile;
    }

    public void setTrustStoreFile(String trustStoreFile) {
        this.trustStoreFile = trustStoreFile;
    }
}
