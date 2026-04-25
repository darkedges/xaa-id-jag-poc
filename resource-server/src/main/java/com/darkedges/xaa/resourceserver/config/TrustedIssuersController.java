package com.darkedges.xaa.resourceserver.config;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

/**
 * Admin REST endpoint for viewing and managing trusted issuers in the resource-server.
 * Trusted issuers are persisted in the resource-as trust registry.
 */
@RestController
@RequestMapping("/admin/trusted-issuers")
public class TrustedIssuersController {

    private static final Logger logger = LoggerFactory.getLogger(TrustedIssuersController.class);

    private final TrustedIssuersRegistry trustedIssuersRegistry;
    private final TrustRegistryClient trustRegistryClient;

    public TrustedIssuersController(TrustedIssuersRegistry trustedIssuersRegistry,
                                    TrustRegistryClient trustRegistryClient) {
        this.trustedIssuersRegistry = trustedIssuersRegistry;
        this.trustRegistryClient = trustRegistryClient;
    }

    /**
     * Get list of all trusted issuers currently loaded in the resource-server.
     */
    @GetMapping
    public ResponseEntity<List<Map<String, String>>> list() {
        var issuers = trustRegistryClient.fetchTrustedIssuers();
        var result = issuers.stream()
                .map(issuer -> Map.of(
                        "issuer", issuer.issuer,
                        "jwksUri", issuer.jwksUri))
                .collect(Collectors.toList());
        return ResponseEntity.ok(result);
    }

    /**
     * Sync trusted issuers from the resource-as trust registry.
     * Clears current in-memory issuers and reloads from the persistent store.
     */
    @PostMapping("/sync")
    public ResponseEntity<Map<String, String>> sync() {
        logger.info("Syncing trusted issuers from resource-as...");
        try {
            trustedIssuersRegistry.reloadTrustedIssuers();
            return ResponseEntity.ok(Map.of(
                    "status", "synced",
                    "message", "Successfully synced trusted issuers from resource-as"));
        } catch (Exception e) {
            logger.error("Failed to sync trusted issuers", e);
            return ResponseEntity.status(500).body(Map.of(
                    "error", "Sync failed: " + e.getMessage()));
        }
    }
}
