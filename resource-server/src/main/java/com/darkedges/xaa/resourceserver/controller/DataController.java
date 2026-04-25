package com.darkedges.xaa.resourceserver.controller;

import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Protected API endpoint - the target of the Cross-App Access flow.
 * <p>
 * Returns the claims from the access token issued by the Resource AS.
 * A successful response proves end-to-end ID-JAG flow:
 * User → IDP → (ID-JAG) → Resource AS → (Access Token) → this API.
 */
@RestController
@RequestMapping({"/api/v1", "/api"})
public class DataController {

    @GetMapping("/todos")
    @PreAuthorize("hasAuthority('SCOPE_todos.read')")
    public ResponseEntity<Map<String, Object>> getTodos(@AuthenticationPrincipal Jwt jwt) {
        return ResponseEntity.ok(buildTodosResponse(jwt, null));
    }

    @GetMapping("/todos/completed")
    @PreAuthorize("hasAuthority('SCOPE_todos.completed.read')")
    public ResponseEntity<Map<String, Object>> getCompletedTodos(@AuthenticationPrincipal Jwt jwt) {
        return ResponseEntity.ok(buildTodosResponse(jwt, Boolean.TRUE));
    }

    @GetMapping("/todos/incomplete")
    @PreAuthorize("hasAuthority('SCOPE_todos.incomplete.read')")
    public ResponseEntity<Map<String, Object>> getIncompleteTodos(@AuthenticationPrincipal Jwt jwt) {
        return ResponseEntity.ok(buildTodosResponse(jwt, Boolean.FALSE));
    }

    @GetMapping("/todos/stats")
    @PreAuthorize("hasAuthority('SCOPE_todos.stats.read')")
    public ResponseEntity<Map<String, Object>> getTodoStats(@AuthenticationPrincipal Jwt jwt) {
        List<Map<String, Object>> todos = sampleTodos();
        long completed = todos.stream().filter(t -> Boolean.TRUE.equals(t.get("completed"))).count();
        long incomplete = todos.size() - completed;

        Map<String, Object> response = new LinkedHashMap<>();
        response.put("success", true);
        response.put("user", jwt.getSubject());
        response.put("scope", jwt.getClaim("scope"));
        response.put("stats", Map.of(
                "total", todos.size(),
                "completed", completed,
                "incomplete", incomplete
        ));
        response.put("iss", jwt.getIssuer() != null ? jwt.getIssuer().toString() : null);
        response.put("expires_at", jwt.getExpiresAt() != null ? jwt.getExpiresAt().toString() : null);
        return ResponseEntity.ok(response);
    }

    private Map<String, Object> buildTodosResponse(Jwt jwt, Boolean completedFilter) {
        List<Map<String, Object>> todos = sampleTodos();
        List<Map<String, Object>> filtered = todos.stream()
                .filter(todo -> completedFilter == null || completedFilter.equals(todo.get("completed")))
                .toList();

        Map<String, Object> response = new LinkedHashMap<>();
        response.put("success", true);
        response.put("count", filtered.size());
        response.put("user", jwt.getSubject());
        response.put("data", filtered);
        response.put("scope", jwt.getClaim("scope"));
        response.put("iss", jwt.getIssuer() != null ? jwt.getIssuer().toString() : null);
        response.put("expires_at", jwt.getExpiresAt() != null ? jwt.getExpiresAt().toString() : null);
        return response;
    }

    private List<Map<String, Object>> sampleTodos() {
        return List.of(
                Map.of("id", "1", "title", "Review XAA specification document", "completed", true),
                Map.of("id", "2", "title", "Implement token exchange API", "completed", true),
                Map.of("id", "3", "title", "Add at_hash validation", "completed", true),
                Map.of("id", "4", "title", "Create endpoint selector UI", "completed", false),
                Map.of("id", "5", "title", "Write integration tests", "completed", false),
                Map.of("id", "6", "title", "Update deployment runbook", "completed", false),
                Map.of("id", "7", "title", "Harden CORS configuration", "completed", true),
                Map.of("id", "8", "title", "Collect stakeholder feedback", "completed", false)
        );
    }
}
