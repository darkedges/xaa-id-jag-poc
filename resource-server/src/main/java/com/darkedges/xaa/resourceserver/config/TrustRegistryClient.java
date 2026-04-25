package com.darkedges.xaa.resourceserver.config;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Client for interacting with the resource-as trust registry API.
 * Fetches list of trusted issuers and their JWKS URIs from the admin trust endpoint.
 */
@Component
public class TrustRegistryClient {

    private static final Logger logger = LoggerFactory.getLogger(TrustRegistryClient.class);
    private static final String FALLBACK_RESOURCE_AS_BASE_URL = "https://auth.resource.xaa.dev";

    private final String resourceAsBaseUrl;
    private final HttpClient httpClient;

    public TrustRegistryClient(
            @Value("${resource-as.base-url:${RESOURCE_AS_BASE_URL:${RESOURCE_AS_URL:https://auth.xaa.darkedges.com}}}") String resourceAsBaseUrl) {
        this.resourceAsBaseUrl = resourceAsBaseUrl;
        this.httpClient = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(5))
                .build();
    }

    /**
     * Fetches the list of trusted issuers from the resource-as admin trust endpoint.
     *
     * @return List of trusted issuers with their JWKS URIs
     */
    public List<TrustedIssuer> fetchTrustedIssuers() {
        List<TrustedIssuer> issuers = fetchTrustedIssuersFromBase(resourceAsBaseUrl);
        if (!issuers.isEmpty()) {
            return issuers;
        }

        if (!FALLBACK_RESOURCE_AS_BASE_URL.equals(resourceAsBaseUrl)) {
            logger.info("Falling back to trust registry at {}", FALLBACK_RESOURCE_AS_BASE_URL);
            issuers = fetchTrustedIssuersFromBase(FALLBACK_RESOURCE_AS_BASE_URL);
        }
        return issuers;
    }

    private List<TrustedIssuer> fetchTrustedIssuersFromBase(String baseUrl) {
        List<TrustedIssuer> issuers = new ArrayList<>();
        try {
            String trustUrl = baseUrl + "/admin/trust";
            HttpRequest request = HttpRequest.newBuilder()
                    .uri(URI.create(trustUrl))
                    .timeout(Duration.ofSeconds(5))
                    .header("Accept", "application/json")
                    .GET()
                    .build();

            HttpResponse<String> response = httpClient.send(request, HttpResponse.BodyHandlers.ofString());

            if (response.statusCode() == 200) {
                // Parse JSON array response
                String json = response.body();
                issuers = parseIssuersFromJson(json);
                logger.info("Loaded {} trusted issuers from resource-as {}", issuers.size(), baseUrl);
            } else {
                logger.warn("Failed to fetch trusted issuers from {}: HTTP {}", trustUrl, response.statusCode());
            }
        } catch (Exception e) {
            logger.warn("Error fetching trusted issuers from resource-as {}", baseUrl, e);
        }
        return issuers;
    }

    private List<TrustedIssuer> parseIssuersFromJson(String json) {
        List<TrustedIssuer> issuers = new ArrayList<>();

        // Expected format: [{"issuer":"...", "jwksUri":"..."}, ...]
        // Extract all issuer/jwksUri pairs
        Pattern issuerPattern = Pattern.compile("\"issuer\"\\s*:\\s*\"([^\"]+)\"");
        Pattern jwksPattern = Pattern.compile("\"jwksUri\"\\s*:\\s*\"([^\"]+)\"");

        Matcher issuers_matcher = issuerPattern.matcher(json);
        Matcher jwks_matcher = jwksPattern.matcher(json);

        List<String> issuerList = new ArrayList<>();
        List<String> jwksList = new ArrayList<>();

        while (issuers_matcher.find()) {
            issuerList.add(issuers_matcher.group(1));
        }

        jwks_matcher = jwksPattern.matcher(json);
        while (jwks_matcher.find()) {
            jwksList.add(jwks_matcher.group(1));
        }

        // Pair them up
        for (int i = 0; i < Math.min(issuerList.size(), jwksList.size()); i++) {
            issuers.add(new TrustedIssuer(issuerList.get(i), jwksList.get(i)));
        }

        return issuers;
    }

    /**
     * Represents a trusted issuer with its JWKS URI.
     */
    public static class TrustedIssuer {
        public final String issuer;
        public final String jwksUri;

        public TrustedIssuer(String issuer, String jwksUri) {
            this.issuer = issuer;
            this.jwksUri = jwksUri;
        }

        @Override
        public String toString() {
            return "TrustedIssuer{" + "issuer='" + issuer + '\'' + ", jwksUri='" + jwksUri + '\'' + '}';
        }
    }
}
