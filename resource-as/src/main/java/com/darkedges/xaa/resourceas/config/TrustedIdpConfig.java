package com.darkedges.xaa.resourceas.config;

import com.nimbusds.jose.JOSEObjectType;
import com.nimbusds.jose.JWSAlgorithm;
import com.nimbusds.jose.proc.DefaultJOSEObjectTypeVerifier;
import com.nimbusds.jose.proc.JWSVerificationKeySelector;
import com.nimbusds.jose.proc.SecurityContext;
import com.nimbusds.jose.jwk.source.RemoteJWKSet;
import com.nimbusds.jwt.proc.DefaultJWTProcessor;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.security.oauth2.core.DelegatingOAuth2TokenValidator;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.jwt.JwtTimestampValidator;
import org.springframework.security.oauth2.jwt.JwtTypeValidator;
import org.springframework.security.oauth2.jwt.NimbusJwtDecoder;

import java.net.MalformedURLException;
import java.net.URL;
import java.util.List;

/**
 * Configures the {@link JwtDecoder} used to validate incoming ID-JAG assertions.
 * <p>
 * Builds the Nimbus {@link DefaultJWTProcessor} directly rather than via the
 * Spring Security builder, because the builder re-applies a default
 * {@code typ=JWT} verifier after calling {@code jwtProcessorCustomizer}, which
 * would override our custom type verifier for {@code oauth-id-jag+jwt}.
 * <p>
 * Only signature and expiry are validated here; all other ID-JAG claims
 * ({@code iss}, {@code aud}, {@code client_id}, JTI replay) are validated
 * manually in {@link com.darkedges.xaa.resourceas.grant.JwtBearerGrantAuthenticationProvider}.
 */
@Configuration
public class TrustedIdpConfig {

    @Bean
    public JwtDecoder idpJwtDecoder(ResourceAsProperties props) {
        try {
            // Accept ONLY oauth-id-jag+jwt - this is the ID-JAG token type per the IETF draft.
            DefaultJOSEObjectTypeVerifier<SecurityContext> typeVerifier =
                    new DefaultJOSEObjectTypeVerifier<>(new JOSEObjectType("oauth-id-jag+jwt"));

            // Fetch signing keys from the IDP's JWKS endpoint.
            RemoteJWKSet<SecurityContext> jwkSet =
                    new RemoteJWKSet<>(new URL(props.getTrustedIdpJwksUri()));

            // Support all RSA signature algorithms (the IDP uses RS256 by default).
            JWSVerificationKeySelector<SecurityContext> keySelector =
                    new JWSVerificationKeySelector<>(JWSAlgorithm.RS256, jwkSet);

            DefaultJWTProcessor<SecurityContext> processor = new DefaultJWTProcessor<>();
            processor.setJWSTypeVerifier(typeVerifier);
            processor.setJWSKeySelector(keySelector);
            // Disable Nimbus built-in claims verification - Spring Security handles exp/nbf/iat,
            // and the provider validates iss/aud/client_id/jti manually.
            processor.setJWTClaimsSetVerifier((claims, ctx) -> { });

            NimbusJwtDecoder decoder = new NimbusJwtDecoder(processor);
            // Spring Security 7's JwtValidators.createDefault() includes JwtTypeValidator("JWT"),
            // which would reject our typ=oauth-id-jag+jwt tokens. Replace it with validators
            // that accept the ID-JAG type instead.
            decoder.setJwtValidator(new DelegatingOAuth2TokenValidator<>(
                    new JwtTimestampValidator(),
                    new JwtTypeValidator(List.of("oauth-id-jag+jwt"))
            ));
            return decoder;
        } catch (MalformedURLException e) {
            throw new IllegalStateException(
                    "Invalid trusted-idp-jwks-uri: " + props.getTrustedIdpJwksUri(), e);
        }
    }
}

