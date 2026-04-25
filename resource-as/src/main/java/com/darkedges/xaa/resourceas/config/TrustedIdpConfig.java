package com.darkedges.xaa.resourceas.config;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.jwt.JwtException;

/**
 * Exposes a delegating {@link JwtDecoder} bean that dispatches to the per-issuer decoder
 * held in {@link TrustRegistry}.
 * <p>
 * The registry is the single source of truth for which IDPs are trusted and how their tokens
 * are verified. Individual decoders are built (and cached) inside {@link TrustRegistry} using
 * the same Nimbus/Spring-Security setup as the original single-issuer implementation.
 * <p>
 * Claim validation ({@code iss}, {@code aud}, {@code client_id}, JTI replay) is still
 * performed by
 * {@link com.darkedges.xaa.resourceas.grant.JwtBearerGrantAuthenticationProvider}.
 */
@Configuration
public class TrustedIdpConfig {

    @Bean
    public JwtDecoder idpJwtDecoder(TrustRegistry registry) {
        return new RegistryDelegatingJwtDecoder(registry);
    }

    /**
     * A {@link JwtDecoder} that:
     * <ol>
     *   <li>Peeks at the unverified {@code iss} header of the JWT.</li>
     *   <li>Looks up the issuer in the {@link TrustRegistry}.</li>
     *   <li>Delegates to the issuer-specific decoder (which verifies signature + expiry).</li>
     * </ol>
     */
    static class RegistryDelegatingJwtDecoder implements JwtDecoder {

        private final TrustRegistry registry;

        RegistryDelegatingJwtDecoder(TrustRegistry registry) {
            this.registry = registry;
        }

        @Override
        public Jwt decode(String token) throws JwtException {
            String issuer = extractIssuerUnsafe(token);
            JwtDecoder delegate = registry.findDecoder(issuer)
                    .orElseThrow(() -> new JwtException("Untrusted issuer: " + issuer));
            return delegate.decode(token);
        }

        /**
         * Extracts the {@code iss} claim from the JWT payload without verifying the signature.
         * This is safe here because the actual signature check is done by the delegate decoder.
         */
        private static String extractIssuerUnsafe(String token) {
            try {
                String[] parts = token.split("\\.");
                if (parts.length < 2) {
                    throw new JwtException("Malformed JWT");
                }
                String payloadPart = parts[1];
                String paddedPayload = payloadPart + "=".repeat((4 - (payloadPart.length() % 4)) % 4);
                byte[] payloadBytes = java.util.Base64.getUrlDecoder().decode(paddedPayload);
                String payload = new String(payloadBytes, java.nio.charset.StandardCharsets.UTF_8);
                // Simple JSON key extraction - no full JSON parse needed for a single field
                int idx = payload.indexOf("\"iss\"");
                if (idx == -1) {
                    throw new JwtException("Missing 'iss' claim");
                }
                int colon = payload.indexOf(':', idx);
                int start = payload.indexOf('"', colon) + 1;
                int end = payload.indexOf('"', start);
                return payload.substring(start, end);
            } catch (JwtException e) {
                throw e;
            } catch (Exception e) {
                throw new JwtException("Cannot extract issuer from token: " + e.getMessage(), e);
            }
        }
    }
}

