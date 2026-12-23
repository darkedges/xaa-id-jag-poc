package com.darkedges.xaa.resourceas.config;

import com.darkedges.xaa.resourceas.grant.JwtBearerGrantAuthenticationConverter;
import com.darkedges.xaa.resourceas.grant.JwtBearerGrantAuthenticationProvider;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.annotation.Order;
import org.springframework.security.config.Customizer;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.oauth2.core.AuthorizationGrantType;
import org.springframework.security.oauth2.core.ClientAuthenticationMethod;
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
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.util.matcher.RequestMatcher;

import java.util.List;
import java.util.UUID;

/**
 * Spring Authorization Server configuration for the Resource AS.
 * <p>
 * Registers the JWT Authorization Grant type
 * ({@code urn:ietf:params:oauth:grant-type:jwt-bearer}) which accepts an ID-JAG
 * (issued by the trusted IDP) and exchanges it for a standard OAuth 2.0 access token.
 * <p>
 * Implements the Resource AS side of draft-ietf-oauth-identity-assertion-authz-grant §4.4.
 */
@Configuration
public class AuthorizationServerConfig {

    private static final org.slf4j.Logger logger = org.slf4j.LoggerFactory.getLogger(AuthorizationServerConfig.class);

    @Bean
    @Order(1)
    public SecurityFilterChain authorizationServerSecurityFilterChain(
            HttpSecurity http,
            JwtDecoder idpJwtDecoder,
            JwtEncoder jwtEncoder,
            ResourceAsProperties props,
            TrustRegistry trustRegistry) throws Exception {

        OAuth2AuthorizationServerConfigurer authorizationServerConfigurer =
                new OAuth2AuthorizationServerConfigurer();

        JwtBearerGrantAuthenticationProvider jwtBearerProvider =
                new JwtBearerGrantAuthenticationProvider(idpJwtDecoder, jwtEncoder, props, trustRegistry);

        authorizationServerConfigurer.tokenEndpoint(tokenEndpoint -> tokenEndpoint
                .accessTokenRequestConverter(new JwtBearerGrantAuthenticationConverter())
                .authenticationProvider(jwtBearerProvider)
        );

        // Advertise jwt-bearer + id-jag profile support in AS metadata
        authorizationServerConfigurer.oidc(oidc -> oidc
                .providerConfigurationEndpoint(ep -> ep
                        .providerConfigurationCustomizer(builder -> builder.claims(claims ->
                                claims.put("authorization_grant_profiles_supported",
                                        List.of("urn:ietf:params:oauth:grant-profile:id-jag"))
                        ))
                )
        );

        RequestMatcher endpointsMatcher = authorizationServerConfigurer.getEndpointsMatcher();

        http.securityMatcher(endpointsMatcher)
                .cors(Customizer.withDefaults())
                .authorizeHttpRequests(auth -> auth.anyRequest().authenticated())
                .csrf(csrf -> csrf.ignoringRequestMatchers(endpointsMatcher))
                .with(authorizationServerConfigurer, Customizer.withDefaults());

        return http.build();
    }

    /**
     * The clients of {@code resource-as.clients}. Each presents ID-JAGs whose {@code client_id} is its own (the identity provider
     * puts it there). What a client may use is checked when it redeems one, in {@link JwtBearerGrantAuthenticationProvider}.
     */
    @Bean
    public RegisteredClientRepository registeredClientRepository(ResourceAsProperties props) {
        List<RegisteredClient> clients = props.getClients().stream().filter(client -> {
            if (!client.usable()) {
                logger.info("Client {} has no secret, identity provider or resources, and is not registered", client.clientId());
            }
            return client.usable();
        }).map(client -> RegisteredClient.withId(UUID.randomUUID().toString())
                .clientId(client.clientId())
                .clientSecret("{noop}" + client.clientSecret())
                .clientAuthenticationMethod(ClientAuthenticationMethod.CLIENT_SECRET_BASIC)
                .authorizationGrantType(new AuthorizationGrantType("urn:ietf:params:oauth:grant-type:jwt-bearer"))
                .scopes(scopes -> client.resources().forEach(resource -> scopes.addAll(resource.scopes())))
                .build()).toList();
        return new InMemoryRegisteredClientRepository(clients);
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
            @Value("${resource-as.issuer}") String issuer) {
        return AuthorizationServerSettings.builder().issuer(issuer).build();
    }
}
