package com.darkedges.xaa.idp.config;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.annotation.Order;
import org.springframework.security.config.Customizer;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.core.userdetails.User;
import org.springframework.security.core.userdetails.UserDetails;
import org.springframework.security.core.userdetails.UserDetailsService;
import org.springframework.security.crypto.factory.PasswordEncoderFactories;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.provisioning.InMemoryUserDetailsManager;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.csrf.CookieCsrfTokenRepository;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.CorsConfigurationSource;
import org.springframework.web.cors.UrlBasedCorsConfigurationSource;
import org.springframework.util.StringUtils;

import java.util.List;

/**
 * Default (non-AS) security filter chain for the IDP server.
 * <p>
 * Provides:
 * <ul>
 *   <li>HTTP Basic authentication for the {@code /test/**} dev endpoints</li>
 *   <li>Form login for the authorization endpoint browser flow</li>
 *   <li>Open access to public endpoints (JWKS, discovery)</li>
 * </ul>
 */
@EnableWebSecurity
@Configuration
public class SecurityConfig {

    @Bean
    @Order(2)
    public SecurityFilterChain defaultSecurityFilterChain(HttpSecurity http) throws Exception {
        http
                .cors(cors -> cors.configurationSource(corsConfigurationSource()))
                .authorizeHttpRequests(auth -> auth
                        .requestMatchers("/test/**").authenticated()
                        .anyRequest().permitAll()
                )
                // Disable CSRF for the two-step login POSTs (demo PoC - no sensitive state)
                .csrf(csrf -> csrf
                        .ignoringRequestMatchers("/login/initiate", "/login/otp")
                )
                .httpBasic(Customizer.withDefaults())
                .formLogin(form -> form
                        .loginPage("/login")
                        // Disable Spring's built-in form-login processing at POST /login;
                        // LoginController handles /login/initiate and /login/otp instead.
                        .loginProcessingUrl("/login-form-disabled")
                        .permitAll()
                )
                .logout(logout -> logout
                        .logoutRequestMatcher(request ->
                                request.getMethod() != null
                                        && request.getMethod().equalsIgnoreCase("GET")
                                        && "/logout".equals(request.getServletPath()))
                        .invalidateHttpSession(true)
                        .clearAuthentication(true)
                        .deleteCookies("JSESSIONID")
                        .logoutSuccessHandler((request, response, authentication) -> {
                                                        String requestedWith = request.getHeader("X-Requested-With");
                                                        if ("XMLHttpRequest".equalsIgnoreCase(requestedWith)) {
                                                                response.setStatus(204);
                                                                return;
                                                        }
                            String continueUrl = request.getParameter("continue");
                            if (StringUtils.hasText(continueUrl)) {
                                response.sendRedirect(continueUrl);
                                return;
                            }
                            response.sendRedirect("/login?logout");
                        })
                );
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

                CorsConfiguration logoutConfig = new CorsConfiguration();
                logoutConfig.setAllowedOrigins(List.of(
                        "https://app.xaa.darkedges.com",
                        "http://localhost:3000",
                        "http://localhost:9003"
                ));
                logoutConfig.setAllowedMethods(List.of("GET", "OPTIONS"));
                logoutConfig.setAllowedHeaders(List.of("*"));
                logoutConfig.setExposedHeaders(List.of("*"));
                logoutConfig.setAllowCredentials(true);

                UrlBasedCorsConfigurationSource source = new UrlBasedCorsConfigurationSource();
                source.registerCorsConfiguration("/oauth2/**", config);
                source.registerCorsConfiguration("/.well-known/**", config);
                source.registerCorsConfiguration("/login", config);
                source.registerCorsConfiguration("/login/**", config);
                source.registerCorsConfiguration("/logout", logoutConfig);
                return source;
        }

    @Bean
    public UserDetailsService userDetailsService() {
        UserDetails alice = User.withUsername("alice")
                .password("{noop}password")
                .roles("USER")
                .build();
        UserDetails bob = User.withUsername("bob")
                .password("{noop}password")
                .roles("USER")
                .build();
        return new InMemoryUserDetailsManager(alice, bob);
    }

    @Bean
    public PasswordEncoder passwordEncoder() {
        return PasswordEncoderFactories.createDelegatingPasswordEncoder();
    }
}
