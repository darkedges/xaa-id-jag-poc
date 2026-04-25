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
 * JWT tokens are validated based on their 'iss' claim against issuers in the trusted registry.
 * Per XAA spec, any token whose issuer is in the registry is accepted.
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
    public SecurityFilterChain securityFilterChain(HttpSecurity http) throws Exception {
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
                .oauth2ResourceServer(rs -> rs.jwt(jwt -> jwt.decoder(trustedIssuersRegistry)))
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
