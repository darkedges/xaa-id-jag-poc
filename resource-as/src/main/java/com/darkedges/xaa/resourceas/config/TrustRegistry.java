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
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Runtime registry of trusted IDPs.
 * <p>
 * Initialized from {@link ResourceAsProperties} at startup. Entries can be added or removed
 * at runtime via the admin REST API without restarting the server.
 * <p>
 * Each entry has a cached {@link JwtDecoder} built lazily from the JWKS URI so that key
 * fetching is deferred until the first token arrives for that issuer.
 */
@Component
public class TrustRegistry {

    /** issuer → trust entry */
    private final Map<String, TrustEntry> entries = new ConcurrentHashMap<>();

    /** issuer → cached JwtDecoder */
    private final Map<String, JwtDecoder> decoders = new ConcurrentHashMap<>();

    public TrustRegistry(ResourceAsProperties props) {
        // Seed the registry from application.yml
        if (props.getTrustedIdpIssuer() != null && props.getTrustedIdpJwksUri() != null) {
            addEntry(props.getTrustedIdpIssuer(), props.getTrustedIdpJwksUri());
        }
    }

    /** Add (or replace) a trusted IDP entry. */
    public synchronized void addEntry(String issuer, String jwksUri) {
        entries.put(issuer, new TrustEntry(issuer, jwksUri));
        // Evict any previously cached decoder so it gets rebuilt on next use.
        decoders.remove(issuer);
    }

    /** Remove a trusted IDP by issuer URI. Returns true if it existed. */
    public synchronized boolean removeEntry(String issuer) {
        decoders.remove(issuer);
        return entries.remove(issuer) != null;
    }

    /** Return all registered trust entries (snapshot). */
    public List<TrustEntry> listEntries() {
        return new ArrayList<>(entries.values());
    }

    /**
     * Find the {@link JwtDecoder} for the given issuer, or empty if not trusted.
     * The decoder is built once and cached.
     */
    public Optional<JwtDecoder> findDecoder(String issuer) {
        TrustEntry entry = entries.get(issuer);
        if (entry == null) {
            return Optional.empty();
        }
        JwtDecoder decoder = decoders.computeIfAbsent(issuer, k -> buildDecoder(entry));
        return Optional.of(decoder);
    }

    /** Returns true if the given issuer is currently trusted. */
    public boolean isTrusted(String issuer) {
        return entries.containsKey(issuer);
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
