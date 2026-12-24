package com.darkedges.xaa.resourceas.config;

import com.nimbusds.jose.JOSEObjectType;
import com.nimbusds.jose.JWSAlgorithm;
import com.nimbusds.jose.proc.DefaultJOSEObjectTypeVerifier;
import com.nimbusds.jose.proc.JWSVerificationKeySelector;
import com.nimbusds.jose.proc.SecurityContext;
import com.nimbusds.jose.jwk.source.RemoteJWKSet;
import com.nimbusds.jwt.proc.DefaultJWTProcessor;
import org.springframework.security.oauth2.core.DelegatingOAuth2TokenValidator;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.jwt.JwtTimestampValidator;
import org.springframework.security.oauth2.jwt.JwtTypeValidator;
import org.springframework.security.oauth2.jwt.NimbusJwtDecoder;
import org.springframework.stereotype.Component;

import java.net.MalformedURLException;
import java.net.URL;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Whose ID-JAGs this server accepts: the identity providers in {@link ResourceAsProperties}, and nobody else.
 * <p>
 * The list is read once at startup. Changing it means changing the settings and deploying again.
 * <p>
 * Each entry has a cached {@link JwtDecoder} built lazily from the JWKS URI so that key
 * fetching is deferred until the first token arrives for that issuer.
 */
@Component
public class TrustRegistry {

    /** issuer → trust entry */
    private final Map<String, TrustEntry> entries;

    /** issuer → cached JwtDecoder */
    private final Map<String, JwtDecoder> decoders = new ConcurrentHashMap<>();

    public TrustRegistry(ResourceAsProperties props) {
        Map<String, TrustEntry> configured = new HashMap<>();
        put(configured, props.getTrustedIdpIssuer(), props.getTrustedIdpJwksUri());
        put(configured, props.getAcmeIdpIssuer(), props.getAcmeIdpJwksUri());
        this.entries = Map.copyOf(configured);
    }

    /** An identity provider with no issuer or no keys is not trusted. */
    private static void put(Map<String, TrustEntry> entries, String issuer, String jwksUri) {
        if (issuer != null && !issuer.isBlank() && jwksUri != null && !jwksUri.isBlank()) {
            entries.putIfAbsent(issuer.strip(), new TrustEntry(issuer.strip(), jwksUri.strip()));
        }
    }

    /**
     * Find the {@link JwtDecoder} for the given issuer, or empty if not trusted.
     * The decoder is built once and cached.
     */
    public Optional<JwtDecoder> findDecoder(String issuer) {
        TrustEntry entry = issuer == null ? null : entries.get(issuer);
        if (entry == null) {
            return Optional.empty();
        }
        JwtDecoder decoder = decoders.computeIfAbsent(issuer, k -> buildDecoder(entry));
        return Optional.of(decoder);
    }

    /** Returns true if the given issuer is trusted. */
    public boolean isTrusted(String issuer) {
        return issuer != null && entries.containsKey(issuer);
    }

    // -------------------------------------------------------------------------
    // Internal decoder construction (mirrors original TrustedIdpConfig logic)
    // -------------------------------------------------------------------------

    private static JwtDecoder buildDecoder(TrustEntry entry) {
        try {
            DefaultJOSEObjectTypeVerifier<SecurityContext> typeVerifier =
                    new DefaultJOSEObjectTypeVerifier<>(new JOSEObjectType("oauth-id-jag+jwt"));

            RemoteJWKSet<SecurityContext> jwkSet =
                    new RemoteJWKSet<>(new URL(entry.getJwksUri()));

            JWSVerificationKeySelector<SecurityContext> keySelector =
                    new JWSVerificationKeySelector<>(JWSAlgorithm.RS256, jwkSet);

            DefaultJWTProcessor<SecurityContext> processor = new DefaultJWTProcessor<>();
            processor.setJWSTypeVerifier(typeVerifier);
            processor.setJWSKeySelector(keySelector);
            processor.setJWTClaimsSetVerifier((claims, ctx) -> { });

            NimbusJwtDecoder decoder = new NimbusJwtDecoder(processor);
            decoder.setJwtValidator(new DelegatingOAuth2TokenValidator<>(
                    new JwtTimestampValidator(),
                    new JwtTypeValidator(List.of("oauth-id-jag+jwt"))
            ));
            return decoder;
        } catch (MalformedURLException e) {
            throw new IllegalStateException(
                    "Invalid JWKS URI for issuer " + entry.getIssuer() + ": " + entry.getJwksUri(), e);
        }
    }
}
