package com.darkedges.xaa.idp.config;

import com.nimbusds.jose.jwk.JWKSet;
import com.nimbusds.jose.jwk.RSAKey;
import com.nimbusds.jose.jwk.source.ImmutableJWKSet;
import com.nimbusds.jose.jwk.source.JWKSource;
import com.nimbusds.jose.proc.SecurityContext;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.security.oauth2.jwt.NimbusJwtEncoder;
import org.springframework.security.config.annotation.web.configuration.OAuth2AuthorizationServerConfiguration;

import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.interfaces.RSAPrivateKey;
import java.security.interfaces.RSAPublicKey;

/**
 * Provides the RSA JWK source, JwtEncoder, and JwtDecoder for the IDP.
 * <p>
 * The IDP uses a single RSA-2048 key pair for:
 * <ul>
 *   <li>Signing OIDC ID Tokens</li>
 *   <li>Signing ID-JAG tokens (typ=oauth-id-jag+jwt)</li>
 *   <li>Validating incoming subject_tokens (ID Tokens) issued by itself</li>
 * </ul>
 * Keys are generated fresh on startup. The JWKS is published at /oauth2/jwks and the
 * Resource AS fetches it from there each time it validates an ID-JAG.
 */
@Configuration
public class KeyConfig {

    @Bean
    public JWKSource<SecurityContext> jwkSource() {
        try {
            KeyPairGenerator generator = KeyPairGenerator.getInstance("RSA");
            generator.initialize(2048);
            KeyPair keyPair = generator.generateKeyPair();

            RSAKey rsaKey = new RSAKey.Builder((RSAPublicKey) keyPair.getPublic())
                    .privateKey((RSAPrivateKey) keyPair.getPrivate())
                    .keyID("idp-signing-key-1")
                    .build();

            return new ImmutableJWKSet<>(new JWKSet(rsaKey));
        } catch (Exception e) {
            throw new IllegalStateException("Failed to generate IDP RSA key pair", e);
        }
    }

    /**
     * JwtDecoder used to validate subject_tokens (ID Tokens issued by this IDP) presented in
     * token-exchange requests.
     */
    @Bean
    public JwtDecoder jwtDecoder(JWKSource<SecurityContext> jwkSource) {
        return OAuth2AuthorizationServerConfiguration.jwtDecoder(jwkSource);
    }

    @Bean
    public JwtEncoder jwtEncoder(JWKSource<SecurityContext> jwkSource) {
        return new NimbusJwtEncoder(jwkSource);
    }
}
