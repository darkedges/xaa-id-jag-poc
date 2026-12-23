package com.darkedges.xaa.resourceas.config;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.annotation.Order;
import org.springframework.http.HttpStatus;
import org.springframework.security.authorization.AuthorizationDecision;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.HttpStatusEntryPoint;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.CorsConfigurationSource;
import org.springframework.web.cors.UrlBasedCorsConfigurationSource;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.List;

/**
 * Default security filter chain for the Resource AS.
 * <p>
 * Permits the AS endpoints matched by the AS filter chain (Order 1). /admin/** decides
 * whose assertions this server accepts, so it needs the administrator token
 * ({@code resource-as.trust-admin-token}) and is closed to everybody when none is set.
 * Everything else is open. Client authentication is handled inside the AS filter chain.
 * CORS is enabled on /admin/** and /oauth2/** so the UI can call admin and token
 * endpoints directly from the browser.
 */
@EnableWebSecurity
@Configuration
public class SecurityConfig {

    /** A shorter token is treated as none: it could be guessed. */
    static final int MIN_TOKEN_LENGTH = 32;

    static boolean isAdministrator(String configured, String authorization) {
        String token = configured == null ? "" : configured.strip();
        return token.length() >= MIN_TOKEN_LENGTH && authorization != null && MessageDigest.isEqual(
                ("Bearer " + token).getBytes(StandardCharsets.UTF_8), authorization.getBytes(StandardCharsets.UTF_8));
    }

    @Bean
    @Order(2)
    public SecurityFilterChain defaultSecurityFilterChain(HttpSecurity http,
            @Value("${resource-as.trust-admin-token:}") String trustAdminToken) throws Exception {
        http
                .exceptionHandling(errors -> errors.authenticationEntryPoint(new HttpStatusEntryPoint(HttpStatus.UNAUTHORIZED)))
                .cors(cors -> cors.configurationSource(corsConfigurationSource()))
                .authorizeHttpRequests(auth -> auth
                        .requestMatchers("/admin/**").access((authentication, context) -> new AuthorizationDecision(
                                isAdministrator(trustAdminToken, context.getRequest().getHeader("Authorization"))))
                        .anyRequest().permitAll())
                .csrf(csrf -> csrf.disable());
        return http.build();
    }

    @Bean
    public CorsConfigurationSource corsConfigurationSource() {
        CorsConfiguration config = new CorsConfiguration();
        config.setAllowedOriginPatterns(List.of("*"));
        config.setAllowedMethods(List.of("GET", "POST", "DELETE", "OPTIONS"));
        config.setAllowedHeaders(List.of("*"));
        config.setExposedHeaders(List.of("*"));
        config.setAllowCredentials(false);

        UrlBasedCorsConfigurationSource source = new UrlBasedCorsConfigurationSource();
        source.registerCorsConfiguration("/admin/**", config);
        source.registerCorsConfiguration("/oauth2/**", config);
        return source;
    }
}
