package com.darkedges.xaa.resourceserver.controller;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import org.springframework.core.MethodParameter;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.filter.OncePerRequestFilter;
import org.springframework.web.method.support.HandlerMethodArgumentResolver;
import org.springframework.web.method.support.ModelAndViewContainer;
import org.springframework.web.context.request.NativeWebRequest;
import org.springframework.web.bind.support.WebDataBinderFactory;

import java.io.IOException;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Map;
import java.util.stream.Stream;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class DataControllerScopeAuthorizationTests {

    private MockMvc mockMvc;

    @BeforeEach
    void setUp() {
        this.mockMvc = MockMvcBuilders.standaloneSetup(new DataController())
                .setCustomArgumentResolvers(new AuthenticationPrincipalJwtResolver())
                .addFilters(new ScopeGuardFilter())
                .build();
    }

    @ParameterizedTest(name = "{0} should return 200 with scope {1}")
    @MethodSource("positiveCases")
    void shouldAllowRequestWhenRequiredScopePresent(String path, String requiredScope) throws Exception {
        mockMvc.perform(get(path).header("X-Scopes", requiredScope))
                .andExpect(status().isOk());
    }

    private static final class AuthenticationPrincipalJwtResolver implements HandlerMethodArgumentResolver {

        @Override
        public boolean supportsParameter(MethodParameter parameter) {
            return parameter.hasParameterAnnotation(AuthenticationPrincipal.class)
                    && Jwt.class.isAssignableFrom(parameter.getParameterType());
        }

        @Override
        public Object resolveArgument(
                MethodParameter parameter,
                ModelAndViewContainer mavContainer,
                NativeWebRequest webRequest,
                WebDataBinderFactory binderFactory) {
            Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
            if (authentication == null) {
                return null;
            }
            Object principal = authentication.getPrincipal();
            return principal instanceof Jwt ? principal : null;
        }
    }

    @ParameterizedTest(name = "{0} should return 403 with scope {1}")
    @MethodSource("negativeCases")
    void shouldDenyRequestWhenScopeDoesNotMatch(String path, String wrongScope) throws Exception {
        mockMvc.perform(get(path).header("X-Scopes", wrongScope))
                .andExpect(status().isForbidden());
    }

    @ParameterizedTest(name = "{0} should return 401 without scope header")
    @MethodSource("positiveCases")
    void shouldRequireAuthentication(String path, String ignored) throws Exception {
        mockMvc.perform(get(path))
                .andExpect(status().isUnauthorized());
    }

    private static Stream<Arguments> positiveCases() {
        return Stream.of(
                Arguments.of("/api/v1/todos", "todos.read"),
                Arguments.of("/api/v1/todos/completed", "todos.completed.read"),
                Arguments.of("/api/v1/todos/incomplete", "todos.incomplete.read"),
                Arguments.of("/api/v1/todos/stats", "todos.stats.read"),
                Arguments.of("/api/todos", "todos.read"),
                Arguments.of("/api/todos/completed", "todos.completed.read"),
                Arguments.of("/api/todos/incomplete", "todos.incomplete.read"),
                Arguments.of("/api/todos/stats", "todos.stats.read")
        );
    }

    private static Stream<Arguments> negativeCases() {
        return Stream.of(
                Arguments.of("/api/v1/todos", "toodos.reads"),
                Arguments.of("/api/v1/todos/completed", "todos.completed.reads"),
                Arguments.of("/api/v1/todos/incomplete", "todos.incomplete"),
                Arguments.of("/api/v1/todos/stats", "todos.stats"),
                Arguments.of("/api/todos", "toodos.reads"),
                Arguments.of("/api/todos/completed", "todos.completed.reads"),
                Arguments.of("/api/todos/incomplete", "todos.incomplete"),
                Arguments.of("/api/todos/stats", "todos.stats")
        );
    }

    private static final class ScopeGuardFilter extends OncePerRequestFilter {

        private static final Map<String, String> REQUIRED_SCOPES = Map.of(
                "/api/v1/todos", "SCOPE_todos.read",
                "/api/v1/todos/completed", "SCOPE_todos.completed.read",
                "/api/v1/todos/incomplete", "SCOPE_todos.incomplete.read",
            "/api/v1/todos/stats", "SCOPE_todos.stats.read",
            "/api/todos", "SCOPE_todos.read",
            "/api/todos/completed", "SCOPE_todos.completed.read",
            "/api/todos/incomplete", "SCOPE_todos.incomplete.read",
            "/api/todos/stats", "SCOPE_todos.stats.read"
        );

        @Override
        protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain filterChain)
                throws ServletException, IOException {
            String requiredScope = REQUIRED_SCOPES.get(request.getRequestURI());
            if (requiredScope == null) {
                filterChain.doFilter(request, response);
                return;
            }

            String scopeHeader = request.getHeader("X-Scopes");
            if (scopeHeader == null || scopeHeader.isBlank()) {
                response.sendError(HttpServletResponse.SC_UNAUTHORIZED);
                return;
            }

            String[] scopes = scopeHeader.trim().split("\\s+");
            Collection<GrantedAuthority> authorities = new ArrayList<>();
            for (String scope : scopes) {
                authorities.add(new SimpleGrantedAuthority("SCOPE_" + scope));
            }

            boolean hasRequiredScope = authorities.stream()
                    .map(GrantedAuthority::getAuthority)
                    .anyMatch(requiredScope::equals);
            if (!hasRequiredScope) {
                response.sendError(HttpServletResponse.SC_FORBIDDEN);
                return;
            }

            Jwt jwt = Jwt.withTokenValue("test-token")
                    .header("alg", "RS256")
                    .subject("customer1:nirving@darkedges.com")
                    .issuer("https://auth.resource.xaa.dev")
                    .issuedAt(Instant.now())
                    .expiresAt(Instant.now().plusSeconds(600))
                    .claim("scope", scopeHeader)
                    .build();

            SecurityContextHolder.getContext().setAuthentication(new JwtAuthenticationToken(jwt, authorities));
            try {
                filterChain.doFilter(request, response);
            } finally {
                SecurityContextHolder.clearContext();
            }
        }
    }
}
