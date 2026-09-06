package com.darkedges.xaa.resourceserver.config;

import com.nimbusds.jose.JWSAlgorithm;
import com.nimbusds.jose.proc.JWSVerificationKeySelector;
import com.nimbusds.jose.proc.SecurityContext;
import com.nimbusds.jose.jwk.source.RemoteJWKSet;
import com.nimbusds.jwt.SignedJWT;
import com.nimbusds.jwt.proc.DefaultJWTProcessor;
import org.springframework.security.oauth2.core.DelegatingOAuth2TokenValidator;
import org.springframework.security.oauth2.core.OAuth2AuthenticationException;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.jwt.JwtException;
import org.springframework.security.oauth2.jwt.JwtTimestampValidator;
import org.springframework.security.oauth2.jwt.NimbusJwtDecoder;
import org.springframework.security.oauth2.server.resource.InvalidBearerTokenException;
import org.springframework.stereotype.Component;
import org.springframework.beans.factory.annotation.Value;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.net.MalformedURLException;
import java.net.URL;
import java.text.ParseException;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import jakarta.annotation.PostConstruct;

/**
 * Multi-issuer JWT decoder that validates tokens based on their 'iss' claim.
 * Per XAA spec, validates any token whose issuer is in the trusted registry.
 * 
 * Loads trusted issuers from the resource-as trust registry on startup for persistence.
 */
@Component
public class TrustedIssuersRegistry implements JwtDecoder {

    private static final Logger logger = LoggerFactory.getLogger(TrustedIssuersRegistry.class);

    private final Map<String, JwtDecoder> decoders = new ConcurrentHashMap<>();
    private final TrustRegistryClient trustRegistryClient;
    private static final String DEFAULT_ISSUER = "https://auth.xaa.darkedges.com";
    private final String defaultJwksUri;

    public TrustedIssuersRegistry(
            TrustRegistryClient trustRegistryClient,
            @Value("${resource-as.default-jwks-uri:http://xaa-id-jag-resource-as:9001/oauth2/jwks}") String defaultJwksUri) {
        this.trustRegistryClient = trustRegistryClient;
        this.defaultJwksUri = defaultJwksUri;
        // Seed only the canonical Resource AS issuer; all other issuers (including aliases)
        // are loaded from the trust registry so their JWKS URIs are correct.
        addIssuer(DEFAULT_ISSUER, this.defaultJwksUri);
    }

    // Legacy administration view only. Resource access uses the configured AS decoder.
    // Do not import assertion trust or contact federation endpoints on startup.
    public void loadTrustedIssuers() {
        reloadTrustedIssuers();
    }

    public synchronized void reloadTrustedIssuers() {
        logger.info("Loading trusted issuers from resource-as trust registry...");
        try {
            // Always keep the canonical default issuer; all others come from the trust registry.
            Map<String, JwtDecoder> newDecoders = new ConcurrentHashMap<>();
            newDecoders.put(DEFAULT_ISSUER, decoders.getOrDefault(DEFAULT_ISSUER, buildDecoder(defaultJwksUri)));

            var trustedIssuers = trustRegistryClient.fetchTrustedIssuers();
            for (var issuer : trustedIssuers) {
                try {
                    newDecoders.put(issuer.issuer, buildDecoder(issuer.jwksUri));
                } catch (Exception e) {
                    logger.warn("Failed to create decoder for issuer {}", issuer.issuer, e);
                }
            }
            
            decoders.clear();
            decoders.putAll(newDecoders);
            logger.info("Successfully loaded {} trusted issuers", trustedIssuers.size());
        } catch (Exception e) {
            logger.warn("Failed to load trusted issuers from resource-as", e);
            logger.info("Using default issuer only: {}", DEFAULT_ISSUER);
        }
    }

    public synchronized void addIssuer(String issuer, String jwksUri) {
        try {
            decoders.put(issuer, buildDecoder(jwksUri));
        } catch (Exception e) {
            throw new IllegalStateException("Failed to create decoder for issuer " + issuer, e);
        }
    }

    public boolean isTrusted(String issuer) {
        return decoders.containsKey(issuer);
    }

    @Override
    public Jwt decode(String token) throws JwtException {
        String issuer = extractIssuerWithoutVerification(token);
        JwtDecoder decoder = decoders.get(issuer);

        // Issuers can be added in resource-as after startup. Refresh once on miss.
        if (decoder == null) {
            logger.info("Issuer {} not currently loaded; refreshing trusted issuers", issuer);
            reloadTrustedIssuers();
            decoder = decoders.get(issuer);
        }

        if (decoder == null) {
            throw new InvalidBearerTokenException("Token issuer is not in the trusted registry");
        }

        try {
            return decoder.decode(token);
        } catch (JwtException e) {
            throw new InvalidBearerTokenException("Token validation failed for trusted issuer", e);
        }
    }

    private String extractIssuerWithoutVerification(String token) {
        try {
            SignedJWT signedJWT = SignedJWT.parse(token);
            String issuer = signedJWT.getJWTClaimsSet().getIssuer();
            if (issuer == null || issuer.isBlank()) {
                throw new InvalidBearerTokenException("Token missing issuer claim");
            }
            return issuer;
        } catch (ParseException e) {
            throw new InvalidBearerTokenException("Invalid JWT format", e);
        }
    }

    private JwtDecoder buildDecoder(String jwksUri) throws MalformedURLException {
        RemoteJWKSet<SecurityContext> jwkSet = new RemoteJWKSet<>(new URL(jwksUri));
        JWSVerificationKeySelector<SecurityContext> keySelector =
                new JWSVerificationKeySelector<>(JWSAlgorithm.RS256, jwkSet);
        DefaultJWTProcessor<SecurityContext> processor = new DefaultJWTProcessor<>();
        processor.setJWSKeySelector(keySelector);
        // Accept access-token JWTs (typ=at+jwt) in addition to default JWT type.
        processor.setJWSTypeVerifier((type, context) -> {
        });
        processor.setJWTClaimsSetVerifier((claims, ctx) -> {});

        NimbusJwtDecoder decoder = new NimbusJwtDecoder(processor);
        decoder.setJwtValidator(new DelegatingOAuth2TokenValidator<>(new JwtTimestampValidator()));
        return decoder;
    }
}
