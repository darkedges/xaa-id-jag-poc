package com.darkedges.xaa.idp.grant;

import com.darkedges.xaa.idp.config.IdpProperties;
import org.springframework.security.authentication.AuthenticationProvider;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.AuthenticationException;
import org.springframework.security.oauth2.core.OAuth2AccessToken;
import org.springframework.security.oauth2.core.OAuth2AuthenticationException;
import org.springframework.security.oauth2.core.OAuth2Error;
import org.springframework.security.oauth2.core.OAuth2ErrorCodes;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.security.oauth2.jwt.JwtEncoderParameters;
import org.springframework.security.oauth2.jwt.JwtException;
import org.springframework.security.oauth2.jose.jws.SignatureAlgorithm;
import org.springframework.security.oauth2.jwt.JwsHeader;
import org.springframework.security.oauth2.jwt.JwtClaimsSet;
import org.springframework.security.oauth2.server.authorization.authentication.OAuth2AccessTokenAuthenticationToken;
import org.springframework.security.oauth2.server.authorization.authentication.OAuth2ClientAuthenticationToken;
import org.springframework.security.oauth2.server.authorization.client.RegisteredClient;
import org.springframework.util.StringUtils;

import java.time.Instant;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

/**
 * Processes {@link TokenExchangeAuthenticationToken} requests.
 * <p>
 * Implements the IDP-side logic of draft-ietf-oauth-identity-assertion-authz-grant §4.3:
 * <ol>
 *   <li>Validates the incoming {@code subject_token} (must be a JWT issued by this IDP)</li>
 *   <li>Verifies the {@code aud} of the subject token matches the requesting {@code client_id}
 *       (per §4.3.3)</li>
 *   <li>Mints a signed ID-JAG with {@code typ: oauth-id-jag+jwt} in the JOSE header</li>
 *   <li>Returns an RFC 8693-shaped response via {@link TokenExchangeResponseHandler}</li>
 * </ol>
 */
public class TokenExchangeAuthenticationProvider implements AuthenticationProvider {

    private static final String ID_JAG_TOKEN_TYPE =
            "urn:ietf:params:oauth:token-type:id-jag";
    private static final String ID_TOKEN_TYPE =
            "urn:ietf:params:oauth:token-type:id_token";
    private static final String ACCESS_TOKEN_TYPE =
            "urn:ietf:params:oauth:token-type:access_token";

    private final JwtDecoder jwtDecoder;
    private final JwtEncoder jwtEncoder;
    private final IdpProperties idpProperties;

    public TokenExchangeAuthenticationProvider(
            JwtDecoder jwtDecoder,
            JwtEncoder jwtEncoder,
            IdpProperties idpProperties) {
        this.jwtDecoder = jwtDecoder;
        this.jwtEncoder = jwtEncoder;
        this.idpProperties = idpProperties;
    }

    @Override
    public Authentication authenticate(Authentication authentication) throws AuthenticationException {
        TokenExchangeAuthenticationToken tokenExchangeAuth =
                (TokenExchangeAuthenticationToken) authentication;

        // 1. Verify client is authenticated
        Authentication clientPrincipal = tokenExchangeAuth.getClientPrincipal();
        if (!(clientPrincipal instanceof OAuth2ClientAuthenticationToken clientAuth)
                || !clientAuth.isAuthenticated()) {
            throw new OAuth2AuthenticationException(OAuth2ErrorCodes.INVALID_CLIENT);
        }
        RegisteredClient registeredClient = clientAuth.getRegisteredClient();

        // 2. Validate requested_token_type
        String requestedTokenType = tokenExchangeAuth.getRequestedTokenType();
        if (!ID_JAG_TOKEN_TYPE.equals(requestedTokenType)) {
            throw new OAuth2AuthenticationException(new OAuth2Error(
                    OAuth2ErrorCodes.INVALID_REQUEST,
                    "requested_token_type must be urn:ietf:params:oauth:token-type:id-jag",
                    null));
        }

        // 3. Validate subject_token_type
        String subjectTokenType = tokenExchangeAuth.getSubjectTokenType();
        if (!ID_TOKEN_TYPE.equals(subjectTokenType) && !ACCESS_TOKEN_TYPE.equals(subjectTokenType)) {
            throw new OAuth2AuthenticationException(new OAuth2Error(
                    OAuth2ErrorCodes.INVALID_REQUEST,
                    "subject_token_type must be id_token or access_token",
                    null));
        }

        // 4. Decode and validate the subject token (must be issued by this IDP)
        Jwt subjectJwt;
        try {
            subjectJwt = jwtDecoder.decode(tokenExchangeAuth.getSubjectToken());
        } catch (JwtException e) {
            throw new OAuth2AuthenticationException(new OAuth2Error(
                    OAuth2ErrorCodes.INVALID_GRANT, "Invalid subject_token: " + e.getMessage(), null));
        }

        // 5. Per §4.3.3: aud of subject token MUST match the authenticated client_id
        assert registeredClient != null;
        List<String> subjectAud = subjectJwt.getAudience();
        if (subjectAud == null || !subjectAud.contains(registeredClient.getClientId())) {
            throw new OAuth2AuthenticationException(new OAuth2Error(
                    OAuth2ErrorCodes.INVALID_GRANT,
                    "subject_token aud does not match the authenticated client_id",
                    null));
        }

        // 6. Require audience param (the Resource AS issuer)
        String audience = tokenExchangeAuth.getAudience();
        if (!StringUtils.hasText(audience)) {
            throw new OAuth2AuthenticationException(new OAuth2Error(
                    OAuth2ErrorCodes.INVALID_REQUEST, "audience is required", null));
        }

        // 7. Resolve the client_id at the Resource AS from the audience mapping
        String resourceClientId = idpProperties.getAudienceToClientId().get(audience);
        if (!StringUtils.hasText(resourceClientId)) {
            throw new OAuth2AuthenticationException(new OAuth2Error(
                    OAuth2ErrorCodes.INVALID_REQUEST,
                    "No client_id mapping found for audience: " + audience,
                    null));
        }

        // 8. Extract identity claims from the subject token
        String sub = subjectJwt.getSubject();
        String email = subjectJwt.getClaimAsString("email");
        Instant authTime = subjectJwt.getClaimAsInstant("auth_time");

        // 9. Mint the ID-JAG
        Instant now = Instant.now();
        Instant expiresAt = now.plusSeconds(300); // 5-minute ID-JAG lifetime

        // JOSE header MUST set typ=oauth-id-jag+jwt per §3.1
        JwsHeader jwsHeader = JwsHeader.with(SignatureAlgorithm.RS256)
                .type("oauth-id-jag+jwt")
                .build();

        JwtClaimsSet.Builder claimsBuilder = JwtClaimsSet.builder()
                .id(UUID.randomUUID().toString())                   // jti
                .issuer(idpProperties.getIssuer())                  // iss
                .subject(sub)                                       // sub
                .audience(List.of(audience))                        // aud = Resource AS issuer
                .claim("client_id", resourceClientId)               // client_id at Resource AS
                .issuedAt(now)
                .expiresAt(expiresAt);

        // Optional claims
        if (StringUtils.hasText(email)) {
            claimsBuilder.claim("email", email);
        }
        if (authTime != null) {
            claimsBuilder.claim("auth_time", authTime.getEpochSecond());
        }
        if (StringUtils.hasText(tokenExchangeAuth.getResource())) {
            claimsBuilder.claim("resource", tokenExchangeAuth.getResource());
        }
        if (StringUtils.hasText(tokenExchangeAuth.getScope())) {
            claimsBuilder.claim("scope", tokenExchangeAuth.getScope());
        }

        Jwt idJag = jwtEncoder.encode(JwtEncoderParameters.from(jwsHeader, claimsBuilder.build()));

        // 10. Wrap in OAuth2AccessToken (value = ID-JAG JWT string)
        //     token_type is overridden to N_A in TokenExchangeResponseHandler
        Set<String> scopes = StringUtils.hasText(tokenExchangeAuth.getScope())
                ? Set.of(tokenExchangeAuth.getScope().split(" "))
                : Set.of();

        OAuth2AccessToken accessToken = new OAuth2AccessToken(
                OAuth2AccessToken.TokenType.BEARER,
                idJag.getTokenValue(),
                now,
                expiresAt,
                scopes);

        Map<String, Object> additionalParameters = new HashMap<>();
        additionalParameters.put("issued_token_type", ID_JAG_TOKEN_TYPE);

        return new OAuth2AccessTokenAuthenticationToken(
                registeredClient, clientPrincipal, accessToken, null, additionalParameters);
    }

    @Override
    public boolean supports(Class<?> authentication) {
        return TokenExchangeAuthenticationToken.class.isAssignableFrom(authentication);
    }
}
