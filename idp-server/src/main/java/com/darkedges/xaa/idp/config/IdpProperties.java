package com.darkedges.xaa.idp.config;

import org.springframework.boot.context.properties.ConfigurationProperties;

import java.util.HashMap;
import java.util.Map;

/**
 * IDP-specific configuration properties.
 * <p>
 * {@code idp.audience-to-client-id} maps the {@code audience} value supplied in a
 * token-exchange request (the Resource AS issuer URI) to the {@code client_id} that the
 * requesting client has registered at that Resource AS. This mapping is embedded in the
 * {@code client_id} claim of the issued ID-JAG.
 */
@ConfigurationProperties(prefix = "idp")
public class IdpProperties {

    private String issuer;
    private Map<String, String> audienceToClientId = new HashMap<>();

    public String getIssuer() {
        return issuer;
    }

    public void setIssuer(String issuer) {
        this.issuer = issuer;
    }

    public Map<String, String> getAudienceToClientId() {
        return audienceToClientId;
    }

    public void setAudienceToClientId(Map<String, String> audienceToClientId) {
        this.audienceToClientId = audienceToClientId;
    }
}
