package com.darkedges.xaa.idp.config;

import com.darkedges.xaa.idp.grant.TokenExchangeAuthenticationConverter;
import com.darkedges.xaa.idp.grant.TokenExchangeAuthenticationProvider;
import com.darkedges.xaa.idp.grant.TokenExchangeResponseHandler;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.annotation.Order;
import org.springframework.security.config.Customizer;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.core.Authentication;
import org.springframework.security.oauth2.core.AuthorizationGrantType;
import org.springframework.security.oauth2.core.ClientAuthenticationMethod;
import org.springframework.security.oauth2.core.oidc.OidcScopes;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.security.oauth2.server.authorization.InMemoryOAuth2AuthorizationConsentService;
import org.springframework.security.oauth2.server.authorization.InMemoryOAuth2AuthorizationService;
import org.springframework.security.oauth2.server.authorization.OAuth2AuthorizationConsentService;
import org.springframework.security.oauth2.server.authorization.OAuth2AuthorizationService;
import org.springframework.security.oauth2.server.authorization.client.InMemoryRegisteredClientRepository;
import org.springframework.security.oauth2.server.authorization.client.RegisteredClient;
import org.springframework.security.oauth2.server.authorization.client.RegisteredClientRepository;
import org.springframework.security.config.annotation.web.configurers.oauth2.server.authorization.OAuth2AuthorizationServerConfigurer;
import org.springframework.security.oauth2.server.authorization.settings.AuthorizationServerSettings;
import org.springframework.security.oauth2.server.authorization.settings.ClientSettings;
import org.springframework.security.oauth2.server.authorization.token.JwtEncodingContext;
import org.springframework.security.oauth2.server.authorization.token.OAuth2TokenCustomizer;
import org.springframework.http.MediaType;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.LoginUrlAuthenticationEntryPoint;
import org.springframework.security.web.util.matcher.MediaTypeRequestMatcher;
import org.springframework.security.web.util.matcher.RequestMatcher;
import org.springframework.util.StringUtils;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Base64;
import java.util.List;
import java.util.UUID;

/**
 * Spring Authorization Server configuration for the IdP.
 * <p>
 * Registers the custom Token Exchange grant type
 * ({@code urn:ietf:params:oauth:grant-type:token-exchange}) with a
 * {@code requested_token_type} of {@code urn:ietf:params:oauth:token-type:id-jag},
 * which produces an Identity Assertion JWT Authorization Grant per
 * draft-ietf-oauth-identity-assertion-authz-grant.
 */
@Configuration
public class AuthorizationServerConfig {

    /**
     * Authorization Server security filter chain (highest priority).
     * Handles all Spring AS managed endpoints: /oauth2/token, /oauth2/jwks,
     * /.well-known/openid-configuration, etc.
     */
    @Bean
    @Order(1)
    public SecurityFilterChain authorizationServerSecurityFilterChain(
            HttpSecurity http,
            JwtDecoder jwtDecoder,
            JwtEncoder jwtEncoder,
            IdpProperties idpProperties) throws Exception {

        OAuth2AuthorizationServerConfigurer authorizationServerConfigurer =
                new OAuth2AuthorizationServerConfigurer();

        TokenExchangeAuthenticationProvider tokenExchangeProvider =
                new TokenExchangeAuthenticationProvider(jwtDecoder, jwtEncoder, idpProperties);

        authorizationServerConfigurer.tokenEndpoint(tokenEndpoint -> tokenEndpoint
                .accessTokenRequestConverter(new TokenExchangeAuthenticationConverter())
                .authenticationProvider(tokenExchangeProvider)
                .accessTokenResponseHandler(new TokenExchangeResponseHandler())
        );

        // Advertise ID-JAG support in the OIDC discovery document
        authorizationServerConfigurer.oidc(oidc -> oidc
                .providerConfigurationEndpoint(ep -> ep
                        .providerConfigurationCustomizer(builder -> builder.claims(claims ->
                                claims.put("identity_chaining_requested_token_types_supported",
                                        List.of("urn:ietf:params:oauth:token-type:id-jag"))
                        ))
                )
        );

        RequestMatcher endpointsMatcher = authorizationServerConfigurer.getEndpointsMatcher();

        // RequestMatcher for browser requests (text/html) EXCLUDING token endpoint.
        // This ensures token-exchange requests return JSON errors, not HTML redirects.
        RequestMatcher htmlRequestsExcludingTokenEndpoint = request ->
                request.getMethod() != null &&
                !request.getMethod().equalsIgnoreCase("POST") &&
                request.getServletPath() != null &&
                !request.getServletPath().startsWith("/oauth2/token") &&
                new MediaTypeRequestMatcher(MediaType.TEXT_HTML).matches(request);

        http.securityMatcher(endpointsMatcher)
                .cors(Customizer.withDefaults())
                .authorizeHttpRequests(auth -> auth.anyRequest().authenticated())
                .csrf(csrf -> csrf.ignoringRequestMatchers(endpointsMatcher))
                // Redirect browser (text/html) GET requests to the custom login page
                // when not yet authenticated, but NOT for token endpoints (POST /oauth2/token).
                .exceptionHandling(exceptions -> exceptions
                        .defaultAuthenticationEntryPointFor(
                                new LoginUrlAuthenticationEntryPoint("/login"),
                                htmlRequestsExcludingTokenEndpoint
                        )
                )
                .with(authorizationServerConfigurer, Customizer.withDefaults());

        return http.build();
    }

    /**
     * Registered clients for the PoC.
     * <p>
     * {@code xaa-client}: the application performing the token exchange (holds the user's ID Token).
     * Supports {@code authorization_code} (for initial OIDC login) and the custom
     * {@code token-exchange} grant type.
     */
    @Bean
    public RegisteredClientRepository registeredClientRepository(@Value("${idp.client-secret:secret}") String clientSecret) {
        RegisteredClient xaaClient = RegisteredClient.withId(UUID.randomUUID().toString())
                .clientId("xaa-client")
                .clientSecret("{noop}" + clientSecret)
                .clientAuthenticationMethod(ClientAuthenticationMethod.CLIENT_SECRET_BASIC)
                // NONE allows PKCE public-client auth (no secret sent from the browser)
                .clientAuthenticationMethod(ClientAuthenticationMethod.NONE)
                .authorizationGrantType(AuthorizationGrantType.AUTHORIZATION_CODE)
                .authorizationGrantType(new AuthorizationGrantType(
                        "urn:ietf:params:oauth:grant-type:token-exchange"))
                .redirectUri("http://localhost:8080/callback")
                .redirectUri("http://app.xaa.darkedges.com:9003/callback")
                // PKCE popup callback URIs
                .redirectUri("https://app.xaa.darkedges.com/auth/callback")
                .redirectUri("http://localhost:3000/auth/callback")
                .redirectUri("http://localhost:9003/auth/callback")
                .redirectUri("http://localhost:19003/auth/callback")
                .scope(OidcScopes.OPENID)
                .scope(OidcScopes.PROFILE)
                .scope(OidcScopes.EMAIL)
                .scope("offline_access")
                .clientSettings(ClientSettings.builder()
                        .requireAuthorizationConsent(false)
                        .requireProofKey(true)
                        .build())
                .build();

        return new InMemoryRegisteredClientRepository(xaaClient);
    }

    @Bean
    public OAuth2AuthorizationService authorizationService() {
        return new InMemoryOAuth2AuthorizationService();
    }

    @Bean
    public OAuth2AuthorizationConsentService authorizationConsentService() {
        return new InMemoryOAuth2AuthorizationConsentService();
    }

    @Bean
    public AuthorizationServerSettings authorizationServerSettings(
            @Value("${idp.issuer}") String issuer) {
        return AuthorizationServerSettings.builder().issuer(issuer).build();
    }

    /**
     * Adds an {@code email} claim to the OIDC ID Token when the authenticated principal's
     * name looks like an email address. This covers the PKCE login flow where the user
     * enters their email in the IdenX login UI.
     */
    @Bean
    public OAuth2TokenCustomizer<JwtEncodingContext> idTokenEmailCustomizer() {
        return context -> {
            if ("id_token".equals(context.getTokenType().getValue())) {
                Authentication principal = context.getPrincipal();
                String username = principal.getName();
                if (username != null && username.contains("@")) {
                    context.getClaims().claim("email", username);
                }

                                if (context.getAuthorization() != null
                                                && context.getAuthorization().getAccessToken() != null
                                                && context.getAuthorization().getAccessToken().getToken() != null) {
                                        String accessTokenValue =
                                                        context.getAuthorization().getAccessToken().getToken().getTokenValue();
                                        if (StringUtils.hasText(accessTokenValue)) {
                                                context.getClaims().claim("at_hash", computeAtHash(accessTokenValue));
                                        }
                                }
            }
        };
    }

        /**
         * OIDC at_hash = base64url(left-most half of SHA-256(access_token bytes)).
         */
        private static String computeAtHash(String accessTokenValue) {
                try {
                        byte[] digest = MessageDigest.getInstance("SHA-256")
                                        .digest(accessTokenValue.getBytes(StandardCharsets.US_ASCII));
                        byte[] leftHalf = new byte[digest.length / 2];
                        System.arraycopy(digest, 0, leftHalf, 0, leftHalf.length);
                        return Base64.getUrlEncoder().withoutPadding().encodeToString(leftHalf);
                } catch (NoSuchAlgorithmException e) {
                        throw new IllegalStateException("SHA-256 algorithm not available", e);
                }
        }
}
