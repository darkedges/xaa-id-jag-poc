package com.darkedges.xaa.resourceas.grant;

import com.darkedges.xaa.resourceas.config.ResourceAsProperties;
import com.darkedges.xaa.resourceas.config.TrustRegistry;
import org.junit.jupiter.api.Test;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.security.oauth2.server.authorization.authentication.OAuth2AccessTokenAuthenticationToken;
import org.springframework.security.oauth2.server.authorization.authentication.OAuth2ClientAuthenticationToken;
import org.springframework.security.oauth2.server.authorization.client.RegisteredClient;

import java.util.List;
import java.util.Set;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class JwtBearerGrantAuthenticationProviderScopeTests {

    private static final String CLIENT_ID = "resource-client";
    private static final String TRUSTED_ISSUER = "https://idp.xaa.darkedges.com";
    private static final String RESOURCE_AS_ISSUER = "https://auth.xaa.darkedges.com";

    @Test
    void shouldParseSpaceDelimitedScopesIntoAccessTokenScopes() {
        String scope = "todos.read todos.completed.read todos.incomplete.read todos.stats.read";
        OAuth2AccessTokenAuthenticationToken result = authenticateWithScope(scope);

        assertThat(result.getAccessToken().getScopes())
                .containsExactlyInAnyOrder(
                        "todos.read",
                        "todos.completed.read",
                        "todos.incomplete.read",
                        "todos.stats.read");
    }

    @Test
    void shouldReturnEmptyScopesWhenScopeClaimMissing() {
        OAuth2AccessTokenAuthenticationToken result = authenticateWithScope(null);

        assertThat(result.getAccessToken().getScopes()).isEmpty();
    }

    @Test
    void shouldReturnEmptyScopesWhenScopeClaimIsBlank() {
        OAuth2AccessTokenAuthenticationToken result = authenticateWithScope("   \t   ");

        assertThat(result.getAccessToken().getScopes()).isEmpty();
    }

    @Test
    void rejectsScopeNotRegisteredForClient() {
        org.assertj.core.api.Assertions.assertThatThrownBy(() -> authenticateWithScope("todos.write"))
                .isInstanceOf(org.springframework.security.oauth2.core.OAuth2AuthenticationException.class);
    }

    @Test
    void deduplicatesScopes() {
        assertThat(authenticateWithScope("todos.read todos.read").getAccessToken().getScopes())
                .containsExactly("todos.read");
    }

    @Test
    void rejectsInvalidAssertionClaims() {
        for (java.util.function.Consumer<Jwt.Builder> mutation : List.<java.util.function.Consumer<Jwt.Builder>>of(
                b -> b.audience(List.of("https://wrong.example")),
                b -> b.header("typ", "JWT"),
                b -> b.claim("client_id", "another-client"),
                b -> b.claim("resource", "https://wrong.example"),
                b -> b.claims(c -> c.remove("exp")),
                b -> b.claims(c -> c.remove("iat")),
                b -> b.claims(c -> c.remove("sub")),
                b -> b.claims(c -> c.remove("jti")),
                b -> b.claim("authorization_details", List.of()),
                b -> b.claim("cnf", java.util.Map.of("jkt", "unhandled")))) {
            org.assertj.core.api.Assertions.assertThatThrownBy(() -> authenticateWithScope("todos.read", mutation))
                    .isInstanceOf(org.springframework.security.oauth2.core.OAuth2AuthenticationException.class);
        }
    }

    private OAuth2AccessTokenAuthenticationToken authenticateWithScope(String scopeClaim) {
        return authenticateWithScope(scopeClaim, b -> {});
    }

    private OAuth2AccessTokenAuthenticationToken authenticateWithScope(String scopeClaim,
            java.util.function.Consumer<Jwt.Builder> mutation) {
        JwtDecoder idpJwtDecoder = mock(JwtDecoder.class);
        JwtEncoder jwtEncoder = mock(JwtEncoder.class);
        ResourceAsProperties props = mock(ResourceAsProperties.class);
        TrustRegistry trustRegistry = mock(TrustRegistry.class);

        RegisteredClient registeredClient = mock(RegisteredClient.class);
        when(registeredClient.getClientId()).thenReturn(CLIENT_ID);
        when(registeredClient.getScopes()).thenReturn(Set.of("todos.read", "todos.completed.read", "todos.incomplete.read", "todos.stats.read"));
        when(registeredClient.getAuthorizationGrantTypes()).thenReturn(Set.of(new org.springframework.security.oauth2.core.AuthorizationGrantType("urn:ietf:params:oauth:grant-type:jwt-bearer")));
        when(props.client(CLIENT_ID)).thenReturn(new ResourceAsProperties.Client(CLIENT_ID, "secret", null, List.of(new ResourceAsProperties.Resource(
                "https://mcp.xaa.darkedges.com/mcp", Set.of("todos.read", "todos.completed.read", "todos.incomplete.read", "todos.stats.read")))));

        OAuth2ClientAuthenticationToken clientAuth = mock(OAuth2ClientAuthenticationToken.class);
        when(clientAuth.isAuthenticated()).thenReturn(true);
        when(clientAuth.getRegisteredClient()).thenReturn(registeredClient);

        when(props.getIssuer()).thenReturn(RESOURCE_AS_ISSUER);
        when(trustRegistry.isTrusted(TRUSTED_ISSUER)).thenReturn(true);

        Jwt idJag = buildIdJag(scopeClaim, mutation);
        when(idpJwtDecoder.decode("assertion-token")).thenReturn(idJag);

        Jwt accessJwt = Jwt.withTokenValue("access-token")
                .header("alg", "RS256")
                .claim("scope", scopeClaim == null ? "" : scopeClaim)
                .build();
        when(jwtEncoder.encode(any())).thenReturn(accessJwt);

        JwtBearerGrantAuthenticationProvider provider =
                new JwtBearerGrantAuthenticationProvider(idpJwtDecoder, jwtEncoder, props, trustRegistry);

        JwtBearerGrantAuthenticationToken grantToken =
                new JwtBearerGrantAuthenticationToken(clientAuth, "assertion-token");

        return (OAuth2AccessTokenAuthenticationToken) provider.authenticate(grantToken);
    }

    private Jwt buildIdJag(String scopeClaim, java.util.function.Consumer<Jwt.Builder> mutation) {
        Jwt.Builder builder = Jwt.withTokenValue("id-jag-token")
                .header("alg", "RS256")
                .header("typ", "oauth-id-jag+jwt")
                .issuer(TRUSTED_ISSUER)
                .subject("customer1:alice@example.com")
                .issuedAt(java.time.Instant.now())
                .expiresAt(java.time.Instant.now().plusSeconds(300))
                .audience(List.of(RESOURCE_AS_ISSUER))
                .claim("client_id", CLIENT_ID)
                .claim("jti", UUID.randomUUID().toString());

        if (scopeClaim != null) {
            builder.claim("scope", scopeClaim);
        }

        mutation.accept(builder);
        return builder.build();
    }
}
