package com.darkedges.xaa.resourceserver.config;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.security.config.annotation.method.configuration.EnableMethodSecurity;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.CorsConfigurationSource;
import org.springframework.web.cors.UrlBasedCorsConfigurationSource;

import java.util.List;

/**
 * Resource Server security configuration.
 * <p>
 * Access tokens are validated against the configured Resource AS and resource audience.
 * IdP assertion trust does not confer resource access.
 */
@EnableWebSecurity
@EnableMethodSecurity
@Configuration
public class SecurityConfig {

    private final TrustedIssuersRegistry trustedIssuersRegistry;

    public SecurityConfig(TrustedIssuersRegistry trustedIssuersRegistry) {
        this.trustedIssuersRegistry = trustedIssuersRegistry;
    }

    @Bean
    public SecurityFilterChain securityFilterChain(HttpSecurity http,
            @org.springframework.beans.factory.annotation.Value("${resource-server.issuer:https://auth.xaa.darkedges.com}") String issuer,
            @org.springframework.beans.factory.annotation.Value("${resource-server.audience:https://api.xaa.darkedges.com/}") String audience,
            @org.springframework.beans.factory.annotation.Value("${resource-as.default-jwks-uri}") String jwksUri) throws Exception {
        var processor = new com.nimbusds.jwt.proc.DefaultJWTProcessor<com.nimbusds.jose.proc.SecurityContext>();
        processor.setJWSKeySelector(new com.nimbusds.jose.proc.JWSVerificationKeySelector<>(
                com.nimbusds.jose.JWSAlgorithm.RS256,
                new com.nimbusds.jose.jwk.source.RemoteJWKSet<>(java.net.URI.create(jwksUri).toURL())));
        processor.setJWSTypeVerifier(new com.nimbusds.jose.proc.DefaultJOSEObjectTypeVerifier<>(
                new com.nimbusds.jose.JOSEObjectType("at+jwt")));
        var decoder = new org.springframework.security.oauth2.jwt.NimbusJwtDecoder(processor);
        decoder.setJwtValidator(new org.springframework.security.oauth2.core.DelegatingOAuth2TokenValidator<>(
                new org.springframework.security.oauth2.jwt.JwtTimestampValidator(),
                new org.springframework.security.oauth2.jwt.JwtIssuerValidator(issuer),
                new org.springframework.security.oauth2.jwt.JwtTypeValidator(java.util.List.of("at+jwt")),
                jwt -> jwt.getAudience().contains(audience) && jwt.getExpiresAt() != null
                        && jwt.getIssuedAt() != null && jwt.getSubject() != null
                        ? org.springframework.security.oauth2.core.OAuth2TokenValidatorResult.success()
                        : org.springframework.security.oauth2.core.OAuth2TokenValidatorResult.failure(
                            new org.springframework.security.oauth2.core.OAuth2Error("invalid_token"))));
        http
                .cors(cors -> cors.configurationSource(corsConfigurationSource()))
                .authorizeHttpRequests(auth -> auth
                        .requestMatchers("/api/v1/todos/completed", "/api/todos/completed")
                            .hasAuthority("SCOPE_todos.completed.read")
                        .requestMatchers("/api/v1/todos/incomplete", "/api/todos/incomplete")
                            .hasAuthority("SCOPE_todos.incomplete.read")
                        .requestMatchers("/api/v1/todos/stats", "/api/todos/stats")
                            .hasAuthority("SCOPE_todos.stats.read")
                        .requestMatchers("/api/v1/todos", "/api/todos")
                            .hasAuthority("SCOPE_todos.read")
                        .requestMatchers("/api/**").authenticated()
                        .anyRequest().permitAll()
                )
                .oauth2ResourceServer(rs -> rs.jwt(jwt -> jwt.decoder(decoder)))
                .csrf(csrf -> csrf.disable());
        return http.build();
    }

    @Bean
    public CorsConfigurationSource corsConfigurationSource() {
        CorsConfiguration config = new CorsConfiguration();
        config.setAllowedOriginPatterns(List.of("*"));
        config.setAllowedMethods(List.of("GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"));
        config.setAllowedHeaders(List.of("*"));
        config.setExposedHeaders(List.of("*"));
        config.setAllowCredentials(false);

        UrlBasedCorsConfigurationSource source = new UrlBasedCorsConfigurationSource();
        source.registerCorsConfiguration("/api/**", config);
        return source;
    }
}
