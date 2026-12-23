package com.darkedges.xaa.resourceas.config;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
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
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.net.MalformedURLException;
import java.net.URL;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Comparator;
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

    private static final Logger logger = LoggerFactory.getLogger(TrustRegistry.class);
    private static final String DEFAULT_TRUST_STORE_FILE = "/data/trust-registry/trust-registry.json";

    /** issuer → trust entry */
    private final Map<String, TrustEntry> entries = new ConcurrentHashMap<>();

    /** issuer → cached JwtDecoder */
    private final Map<String, JwtDecoder> decoders = new ConcurrentHashMap<>();
    private final ObjectMapper objectMapper = new ObjectMapper();
    private final Path trustStorePath;

    public TrustRegistry(ResourceAsProperties props) {
        String configuredPath = props.getTrustStoreFile();
        this.trustStorePath = Paths.get(
                configuredPath == null || configuredPath.isBlank()
                        ? DEFAULT_TRUST_STORE_FILE
                        : configuredPath);

        // Load persisted entries first so they are not overwritten by the seed.
        loadPersistedEntries();

        // Seed the default IDP from application.yml (only adds if not already present;
        // addEntry also persists the merged state so the seed is preserved going forward).
        seed(props.getTrustedIdpIssuer(), props.getTrustedIdpJwksUri());
        seed(props.getAcmeIdpIssuer(), props.getAcmeIdpJwksUri());
    }

    private void seed(String issuer, String jwksUri) {
        if (issuer != null && !issuer.isBlank() && jwksUri != null && !jwksUri.isBlank() && !entries.containsKey(issuer)) {
            addEntry(issuer, jwksUri);
        }
    }

    /** Add (or replace) a trusted IDP entry. */
    public synchronized void addEntry(String issuer, String jwksUri) {
        entries.put(issuer, new TrustEntry(issuer, jwksUri));
        // Evict any previously cached decoder so it gets rebuilt on next use.
        decoders.remove(issuer);
        persistEntries();
    }

    /** Remove a trusted IDP by issuer URI. Returns true if it existed. */
    public synchronized boolean removeEntry(String issuer) {
        decoders.remove(issuer);
        boolean removed = entries.remove(issuer) != null;
        if (removed) {
            persistEntries();
        }
        return removed;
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

    private synchronized void loadPersistedEntries() {
        if (!Files.exists(trustStorePath)) {
            logger.info("No persisted trust registry found at {}", trustStorePath);
            return;
        }

        try {
            JsonNode root = objectMapper.readTree(trustStorePath.toFile());
            if (!root.isArray()) {
                logger.warn("Ignoring malformed trust registry file at {} (expected JSON array)", trustStorePath);
                return;
            }

            int loaded = 0;
            for (JsonNode node : root) {
                String issuer = node.path("issuer").asText("").strip();
                String jwksUri = node.path("jwksUri").asText("").strip();
                if (issuer.isBlank() || jwksUri.isBlank()) {
                    continue;
                }
                entries.put(issuer, new TrustEntry(issuer, jwksUri));
                decoders.remove(issuer);
                loaded++;
            }
            logger.info("Loaded {} persisted trust entries from {}", loaded, trustStorePath);
        } catch (IOException e) {
            logger.warn("Failed to load persisted trust registry from {}", trustStorePath, e);
        }
    }

    private synchronized void persistEntries() {
        try {
            Path parent = trustStorePath.getParent();
            if (parent != null) {
                Files.createDirectories(parent);
            }

            List<Map<String, String>> rows = entries.values().stream()
                    .sorted(Comparator.comparing(TrustEntry::getIssuer))
                    .map(e -> Map.of("issuer", e.getIssuer(), "jwksUri", e.getJwksUri()))
                    .toList();

            objectMapper.writerWithDefaultPrettyPrinter().writeValue(trustStorePath.toFile(), rows);
        } catch (IOException e) {
            logger.warn("Failed to persist trust registry to {}", trustStorePath, e);
        }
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
