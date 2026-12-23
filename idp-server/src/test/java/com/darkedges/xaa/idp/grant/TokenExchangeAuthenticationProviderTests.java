package com.darkedges.xaa.idp.grant;

import com.darkedges.xaa.idp.config.IdpProperties;
import org.junit.jupiter.api.Test;
import org.springframework.security.oauth2.core.OAuth2AuthenticationException;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.security.oauth2.server.authorization.authentication.OAuth2AccessTokenAuthenticationToken;
import org.springframework.security.oauth2.server.authorization.authentication.OAuth2ClientAuthenticationToken;
import org.springframework.security.oauth2.server.authorization.client.RegisteredClient;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.function.Consumer;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

class TokenExchangeAuthenticationProviderTests {
    @Test
    void acceptsAuthorizationCodeIdTokenWithoutTyp() {
        assertThat(exchange(b -> {}).getAccessToken().getTokenValue()).isEqualTo("id-jag");
    }

    @Test
    void acceptsExplicitJwtIdToken() {
        assertThat(exchange(b -> b.header("typ", "JWT")).getAccessToken().getTokenValue()).isEqualTo("id-jag");
    }

    @Test
    void rejectsExplicitNonIdTokenTypes() {
        for (String typ : List.of("at+jwt", "oauth-id-jag+jwt", "unexpected")) {
            assertThatThrownBy(() -> exchange(b -> b.header("typ", typ)))
                    .isInstanceOf(OAuth2AuthenticationException.class);
        }
    }

    @Test
    void missingTypDoesNotBypassIdentityValidation() {
        for (Consumer<Jwt.Builder> mutation : List.<Consumer<Jwt.Builder>>of(
                b -> b.issuer("https://untrusted.example"),
                b -> b.audience(List.of("another-client")),
                b -> b.expiresAt(Instant.now().minusSeconds(1)),
                b -> b.claims(c -> c.remove("exp")),
                b -> b.claims(c -> c.remove("sub")))) {
            assertThatThrownBy(() -> exchange(mutation)).isInstanceOf(OAuth2AuthenticationException.class);
        }
    }

    private OAuth2AccessTokenAuthenticationToken exchange(Consumer<Jwt.Builder> mutation) {
        var decoder = mock(JwtDecoder.class);
        var encoder = mock(JwtEncoder.class);
        var client = mock(RegisteredClient.class);
        when(client.getClientId()).thenReturn("xaa-client");
        var principal = mock(OAuth2ClientAuthenticationToken.class);
        when(principal.isAuthenticated()).thenReturn(true);
        when(principal.getRegisteredClient()).thenReturn(client);
        var props = new IdpProperties();
        props.setIssuer("https://idp.xaa.darkedges.com");
        props.setAudienceToClientId(Map.of("https://auth.xaa.darkedges.com", "xaa-resource-client"));
        var builder = Jwt.withTokenValue("id-token").header("alg", "RS256")
                .issuer(props.getIssuer()).subject("alice@example.com").audience(List.of("xaa-client"))
                .issuedAt(Instant.now().minusSeconds(60)).expiresAt(Instant.now().plusSeconds(300));
        mutation.accept(builder);
        when(decoder.decode("id-token")).thenReturn(builder.build());
        when(encoder.encode(any())).thenReturn(Jwt.withTokenValue("id-jag").header("alg", "RS256")
                .subject("alice@example.com").build());
        var provider = new TokenExchangeAuthenticationProvider(decoder, encoder, props);
        var request = new TokenExchangeAuthenticationToken(principal, "id-token",
                "urn:ietf:params:oauth:token-type:id_token", "urn:ietf:params:oauth:token-type:id-jag",
                "https://auth.xaa.darkedges.com", "todos.read", "https://mcp.xaa.darkedges.com/mcp");
        return (OAuth2AccessTokenAuthenticationToken) provider.authenticate(request);
    }
}
