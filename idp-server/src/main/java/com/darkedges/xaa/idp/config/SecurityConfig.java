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
                );
        return http.build();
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
