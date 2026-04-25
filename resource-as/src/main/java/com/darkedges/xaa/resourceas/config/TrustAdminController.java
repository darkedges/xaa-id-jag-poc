package com.darkedges.xaa.resourceas.config;

import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Admin REST controller for managing the runtime trust registry.
 *
 * <pre>
 * GET    /admin/trust            – list all trusted IDPs
 * POST   /admin/trust            – add a trusted IDP  { "trustUrl": "https://idp.example.com" }
 * DELETE /admin/trust?issuer=... – remove a trusted IDP by issuer URI
 * </pre>
 *
 * This endpoint is intentionally unauthenticated in this PoC.
 * In production it should be protected (e.g. require an admin Bearer token).
 */
@RestController
@RequestMapping("/admin/trust")
public class TrustAdminController {

    private final TrustRegistry registry;
    private final HttpClient httpClient = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(5))
            .build();

    public TrustAdminController(TrustRegistry registry) {
        this.registry = registry;
    }

    private static String parseJsonStringField(String json, String field) {
        Pattern pattern = Pattern.compile("\"" + Pattern.quote(field) + "\"\\s*:\\s*\"([^\"]+)\"");
        Matcher matcher = pattern.matcher(json);
        if (!matcher.find()) {
            return "";
        }
        return matcher.group(1).strip();
    }

    @GetMapping
    public List<Map<String, String>> list() {
        return registry.listEntries().stream()
                .map(e -> Map.of("issuer", e.getIssuer(), "jwksUri", e.getJwksUri()))
                .toList();
    }

    @PostMapping
    public ResponseEntity<Map<String, String>> add(@RequestBody Map<String, String> body) {
        String trustUrl = body.get("trustUrl");
        if (trustUrl == null || trustUrl.isBlank()) {
            return ResponseEntity.badRequest()
                .body(Map.of("error", "trustUrl is required"));
        }

        String normalizedTrustUrl = trustUrl.strip();
        String discoveryUrl = normalizedTrustUrl.contains("/.well-known/openid-configuration")
            ? normalizedTrustUrl
            : normalizedTrustUrl.replaceAll("/+$", "") + "/.well-known/openid-configuration";

        String issuer;
        String jwksUri;
        try {
            HttpRequest request = HttpRequest.newBuilder()
                .uri(URI.create(discoveryUrl))
                .timeout(Duration.ofSeconds(8))
                .header("Accept", "application/json")
                .GET()
                .build();

            HttpResponse<String> response = httpClient.send(request, HttpResponse.BodyHandlers.ofString());
            if (response.statusCode() < 200 || response.statusCode() >= 300) {
            return ResponseEntity.badRequest().body(Map.of(
                "error", "Failed to load discovery document",
                "discoveryUrl", discoveryUrl,
                "status", String.valueOf(response.statusCode())
            ));
            }

            String discoveryJson = response.body();
            issuer = parseJsonStringField(discoveryJson, "issuer");
            jwksUri = parseJsonStringField(discoveryJson, "jwks_uri");
        } catch (Exception e) {
            return ResponseEntity.badRequest().body(Map.of(
                "error", "Discovery lookup failed: " + e.getMessage(),
                "discoveryUrl", discoveryUrl
            ));
        }

        if (issuer == null || issuer.isBlank()) {
            return ResponseEntity.badRequest()
                .body(Map.of("error", "Discovery document missing issuer", "discoveryUrl", discoveryUrl));
        }
        if (jwksUri == null || jwksUri.isBlank()) {
            return ResponseEntity.badRequest()
                .body(Map.of("error", "Discovery document missing jwks_uri", "discoveryUrl", discoveryUrl));
        }

        registry.addEntry(issuer, jwksUri);
        return ResponseEntity.ok(Map.of(
            "trustUrl", normalizedTrustUrl,
            "discoveryUrl", discoveryUrl,
            "issuer", issuer,
            "jwksUri", jwksUri,
                "status", "added"));
    }

    @DeleteMapping
    public ResponseEntity<Map<String, String>> remove(
            @RequestParam("issuer") String issuer) {
        boolean removed = registry.removeEntry(issuer);
        if (!removed) {
            return ResponseEntity.status(404)
                    .body(Map.of("error", "Issuer not found: " + issuer));
        }
        return ResponseEntity.ok(Map.of("issuer", issuer, "status", "removed"));
    }
}
