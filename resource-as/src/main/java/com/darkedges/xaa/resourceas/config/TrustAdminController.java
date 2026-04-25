package com.darkedges.xaa.resourceas.config;

import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.Map;

/**
 * Admin REST controller for managing the runtime trust registry.
 *
 * <pre>
 * GET    /admin/trust            – list all trusted IDPs
 * POST   /admin/trust            – add a trusted IDP  { "issuer": "...", "jwksUri": "..." }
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

    public TrustAdminController(TrustRegistry registry) {
        this.registry = registry;
    }

    @GetMapping
    public List<Map<String, String>> list() {
        return registry.listEntries().stream()
                .map(e -> Map.of("issuer", e.getIssuer(), "jwksUri", e.getJwksUri()))
                .toList();
    }

    @PostMapping
    public ResponseEntity<Map<String, String>> add(@RequestBody Map<String, String> body) {
        String issuer = body.get("issuer");
        String jwksUri = body.get("jwksUri");

        if (issuer == null || issuer.isBlank()) {
            return ResponseEntity.badRequest()
                    .body(Map.of("error", "issuer is required"));
        }
        if (jwksUri == null || jwksUri.isBlank()) {
            return ResponseEntity.badRequest()
                    .body(Map.of("error", "jwksUri is required"));
        }

        registry.addEntry(issuer.strip(), jwksUri.strip());
        return ResponseEntity.ok(Map.of(
                "issuer", issuer.strip(),
                "jwksUri", jwksUri.strip(),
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
