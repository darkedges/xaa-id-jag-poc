package com.darkedges.xaa.idp.grant;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.security.core.Authentication;
import org.springframework.security.oauth2.core.OAuth2AccessToken;
import org.springframework.security.oauth2.core.endpoint.OAuth2AccessTokenResponse;
import org.springframework.security.oauth2.core.http.converter.OAuth2AccessTokenResponseHttpMessageConverter;
import org.springframework.security.oauth2.server.authorization.authentication.OAuth2AccessTokenAuthenticationToken;
import org.springframework.security.web.authentication.AuthenticationSuccessHandler;
import org.springframework.http.converter.HttpMessageConverter;
import org.springframework.http.server.ServletServerHttpResponse;

import java.io.IOException;
import java.io.PrintWriter;
import java.time.Duration;
import java.time.Instant;
import java.util.HashMap;
import java.util.Map;

/**
 * Writes an RFC 8693-compliant token exchange response when the issued token type is
 * {@code urn:ietf:params:oauth:token-type:id-jag}.
 * <p>
 * The standard Spring AS success handler always writes {@code "token_type": "Bearer"},
 * which is incorrect for ID-JAG — RFC 8693 §2.2.1 requires {@code "token_type": "N_A"}.
 * This handler intercepts those responses and writes the correct shape.
 */
public class TokenExchangeResponseHandler implements AuthenticationSuccessHandler {

    private static final String ID_JAG_TOKEN_TYPE =
            "urn:ietf:params:oauth:token-type:id-jag";

    private final HttpMessageConverter<OAuth2AccessTokenResponse> tokenResponseConverter =
            new OAuth2AccessTokenResponseHttpMessageConverter();

    @Override
    public void onAuthenticationSuccess(
            HttpServletRequest request,
            HttpServletResponse response,
            Authentication authentication) throws IOException {

        if (!(authentication instanceof OAuth2AccessTokenAuthenticationToken tokenAuth)) {
            return;
        }

        Map<String, Object> additionalParams = tokenAuth.getAdditionalParameters();
        if (!ID_JAG_TOKEN_TYPE.equals(additionalParams.get("issued_token_type"))) {
            // Not an ID-JAG response — write a standard OAuth2 token response so that
            // authorization_code exchanges (PKCE) return id_token, access_token etc.
            writeStandardTokenResponse(response, tokenAuth);
            return;
        }

        // RFC 8693 §2.2 response shape — written manually to avoid Jackson dependency
        OAuth2AccessToken token = tokenAuth.getAccessToken();
        long expiresIn = 300;
        if (token.getExpiresAt() != null) {
            expiresIn = Duration.between(Instant.now(), token.getExpiresAt()).getSeconds();
        }

        StringBuilder json = new StringBuilder();
        json.append("{");
        json.append("\"issued_token_type\":\"").append(ID_JAG_TOKEN_TYPE).append("\",");
        json.append("\"access_token\":\"").append(escapeJson(token.getTokenValue())).append("\",");
        json.append("\"token_type\":\"N_A\",");
        json.append("\"expires_in\":").append(expiresIn);
        if (!token.getScopes().isEmpty()) {
            json.append(",\"scope\":\"")
                .append(escapeJson(String.join(" ", token.getScopes())))
                .append("\"");
        }
        json.append("}");

        response.setStatus(HttpServletResponse.SC_OK);
        response.setHeader(HttpHeaders.CONTENT_TYPE,
                MediaType.APPLICATION_JSON_VALUE + ";charset=UTF-8");
        response.setHeader(HttpHeaders.CACHE_CONTROL, "no-store");
        response.setHeader("Pragma", "no-cache");
        try (PrintWriter writer = response.getWriter()) {
            writer.write(json.toString());
        }
    }

    /** Minimal JSON string escaping for JWT values (which should contain no special chars). */
    private static String escapeJson(String value) {
        return value.replace("\\", "\\\\").replace("\"", "\\\"");
    }

    /**
     * Writes a standard OAuth2/OIDC token response using Spring's built-in converter.
     * Used for authorization_code (PKCE) exchanges so id_token, access_token, token_type etc.
     * are returned correctly.
     */
    private void writeStandardTokenResponse(
            HttpServletResponse response,
            OAuth2AccessTokenAuthenticationToken tokenAuth) throws IOException {

        OAuth2AccessToken accessToken = tokenAuth.getAccessToken();

        OAuth2AccessTokenResponse.Builder builder = OAuth2AccessTokenResponse
                .withToken(accessToken.getTokenValue())
                .tokenType(accessToken.getTokenType())
                .scopes(accessToken.getScopes());

        if (accessToken.getExpiresAt() != null) {
            long expiresIn = Duration.between(Instant.now(), accessToken.getExpiresAt()).getSeconds();
            builder.expiresIn(expiresIn);
        }

        if (tokenAuth.getRefreshToken() != null) {
            builder.refreshToken(tokenAuth.getRefreshToken().getTokenValue());
        }

        Map<String, Object> additionalParams = tokenAuth.getAdditionalParameters();
        if (!additionalParams.isEmpty()) {
            Map<String, Object> extra = new HashMap<>(additionalParams);
            builder.additionalParameters(extra);
        }

        OAuth2AccessTokenResponse tokenResponse = builder.build();

        response.setHeader(HttpHeaders.CACHE_CONTROL, "no-store");
        response.setHeader("Pragma", "no-cache");

        ServletServerHttpResponse httpResponse = new ServletServerHttpResponse(response);
        tokenResponseConverter.write(tokenResponse, null, httpResponse);
    }
}
