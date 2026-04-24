package com.darkedges.xaa.idp.web;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.core.userdetails.UserDetails;
import org.springframework.security.oauth2.jose.jws.SignatureAlgorithm;
import org.springframework.security.oauth2.jwt.JwsHeader;
import org.springframework.security.oauth2.jwt.JwtClaimsSet;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.security.oauth2.jwt.JwtEncoderParameters;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * Development-only controller that issues a signed OIDC ID Token for an authenticated user.
 * <p>
 * This endpoint is used by {@code test-flow.sh} to bootstrap the full four-step ID-JAG flow
 * without requiring a browser-based authorization code redirect.
 * <p>
 * <strong>This endpoint must NOT be present in production deployments.</strong>
 * <p>
 * Usage (HTTP Basic auth with alice/password):
 * <pre>
 *   GET /test/id-token?clientId=xaa-client
 *   Authorization: Basic YWxpY2U6cGFzc3dvcmQ=
 * </pre>
 */
@RestController
@RequestMapping("/test")
public class DevTokenController {

    private final JwtEncoder jwtEncoder;
    private final String idpIssuer;

    public DevTokenController(JwtEncoder jwtEncoder,
                              @Value("${idp.issuer}") String idpIssuer) {
        this.jwtEncoder = jwtEncoder;
        this.idpIssuer = idpIssuer;
    }

    @GetMapping("/id-token")
    public ResponseEntity<Map<String, String>> issueTestIdToken(
            @RequestParam String clientId,
            @AuthenticationPrincipal UserDetails userDetails) {

        Instant now = Instant.now();

        // Issue a standard JWT ID Token; aud = clientId (per §4.3.3 validation in TokenExchangeAuthenticationProvider)
        JwsHeader header = JwsHeader.with(SignatureAlgorithm.RS256)
                .type("JWT")
                .build();

        JwtClaimsSet claims = JwtClaimsSet.builder()
                .id(UUID.randomUUID().toString())
                .issuer(idpIssuer)
                .subject(userDetails.getUsername())
                .audience(List.of(clientId))
                .issuedAt(now)
                .expiresAt(now.plusSeconds(3600))
                .claim("email", userDetails.getUsername() + "@xaa.darkedges.com")
                .claim("name", "Test User - " + userDetails.getUsername())
                .claim("auth_time", now.getEpochSecond())
                .claim("amr", List.of("pwd"))
                .build();

        String idToken = jwtEncoder
                .encode(JwtEncoderParameters.from(header, claims))
                .getTokenValue();

        return ResponseEntity.ok(Map.of("id_token", idToken));
    }
}
