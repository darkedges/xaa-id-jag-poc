package com.darkedges.xaa.idp.grant;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.core.OAuth2AuthenticationException;
import org.springframework.security.oauth2.core.OAuth2Error;
import org.springframework.security.oauth2.core.OAuth2ErrorCodes;
import org.springframework.security.oauth2.core.endpoint.OAuth2ParameterNames;
import org.springframework.security.web.authentication.AuthenticationConverter;
import org.springframework.util.StringUtils;

/**
 * Extracts a {@link TokenExchangeAuthenticationToken} from an HTTP token-exchange request.
 * <p>
 * Only handles requests where {@code grant_type=urn:ietf:params:oauth:grant-type:token-exchange}.
 * Returns {@code null} for all other grant types, allowing Spring AS to delegate to other converters.
 */
public class TokenExchangeAuthenticationConverter implements AuthenticationConverter {

    private static final String TOKEN_EXCHANGE_GRANT_TYPE =
            "urn:ietf:params:oauth:grant-type:token-exchange";

    @Override
    public Authentication convert(HttpServletRequest request) {
        String grantType = request.getParameter(OAuth2ParameterNames.GRANT_TYPE);
        if (!TOKEN_EXCHANGE_GRANT_TYPE.equals(grantType)) {
            return null;
        }

        // By this point OAuth2ClientAuthenticationFilter has already authenticated the client
        Authentication clientPrincipal = SecurityContextHolder.getContext().getAuthentication();

        String subjectToken = request.getParameter("subject_token");
        if (!StringUtils.hasText(subjectToken)) {
            throw new OAuth2AuthenticationException(new OAuth2Error(
                    OAuth2ErrorCodes.INVALID_REQUEST, "subject_token is required", null));
        }

        String subjectTokenType = request.getParameter("subject_token_type");
        if (!StringUtils.hasText(subjectTokenType)) {
            throw new OAuth2AuthenticationException(new OAuth2Error(
                    OAuth2ErrorCodes.INVALID_REQUEST, "subject_token_type is required", null));
        }

        String requestedTokenType = request.getParameter("requested_token_type");
        String audience = request.getParameter("audience");
        String scope = request.getParameter("scope");
        String resource = request.getParameter("resource");

        return new TokenExchangeAuthenticationToken(
                clientPrincipal, subjectToken, subjectTokenType,
                requestedTokenType, audience, scope, resource);
    }
}
