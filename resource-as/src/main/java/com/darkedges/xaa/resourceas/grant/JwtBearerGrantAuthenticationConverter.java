package com.darkedges.xaa.resourceas.grant;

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
 * Extracts a {@link JwtBearerGrantAuthenticationToken} from an HTTP token request.
 * <p>
 * Only handles requests where
 * {@code grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer}.
 */
public class JwtBearerGrantAuthenticationConverter implements AuthenticationConverter {

    private static final String JWT_BEARER_GRANT_TYPE =
            "urn:ietf:params:oauth:grant-type:jwt-bearer";

    @Override
    public Authentication convert(HttpServletRequest request) {
        String grantType = request.getParameter(OAuth2ParameterNames.GRANT_TYPE);
        if (!JWT_BEARER_GRANT_TYPE.equals(grantType)) {
            return null;
        }

        Authentication clientPrincipal = SecurityContextHolder.getContext().getAuthentication();

        String assertion = request.getParameter("assertion");
        if (!StringUtils.hasText(assertion)) {
            throw new OAuth2AuthenticationException(new OAuth2Error(
                    OAuth2ErrorCodes.INVALID_REQUEST, "assertion is required", null));
        }

        return new JwtBearerGrantAuthenticationToken(clientPrincipal, assertion);
    }
}
