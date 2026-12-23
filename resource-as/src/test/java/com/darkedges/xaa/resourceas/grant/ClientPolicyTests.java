package com.darkedges.xaa.resourceas.grant;

import com.nimbusds.jose.JOSEObjectType;
import com.nimbusds.jose.JWSAlgorithm;
import com.nimbusds.jose.JWSHeader;
import com.nimbusds.jose.crypto.RSASSASigner;
import com.nimbusds.jose.jwk.JWKSet;
import com.nimbusds.jose.jwk.RSAKey;
import com.nimbusds.jwt.JWTClaimsSet;
import com.nimbusds.jwt.SignedJWT;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.security.oauth2.server.authorization.client.RegisteredClientRepository;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

import java.net.InetSocketAddress;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.security.KeyPairGenerator;
import java.security.interfaces.RSAPublicKey;
import java.time.Instant;
import java.util.Base64;
import java.util.Date;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/** Which client may use which server and scopes, with assertions from which identity provider. Real requests, real signatures. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class ClientPolicyTests {

    private static final String AUTHSTACK = "https://authstack.example/env/as";
    private static final String DEMO_IDP = "https://idp.xaa.darkedges.com";
    private static final String CRM = "https://mcp.xaa.darkedges.com/crm/mcp";
    private static final String TICKETS = "https://mcp.xaa.darkedges.com/tickets/mcp";
    private static final String SERVICES = "https://mcp.xaa.darkedges.com/services/mcp";
    private static final String GATEWAY = "finance-tools-gateway";
    private static final String AGENT = "invoice-review-agent";
    private static final String SECRET = UUID.randomUUID().toString();

    private static RSAKey authstackKey;
    private static RSAKey demoKey;
    private static HttpServer keys;

    @LocalServerPort
    int port;

    @Autowired
    RegisteredClientRepository clients;

    @DynamicPropertySource
    static void properties(DynamicPropertyRegistry registry) throws Exception {
        authstackKey = key("authstack");
        demoKey = key("demo");
        keys = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        serve("/authstack", authstackKey);
        serve("/demo", demoKey);
        keys.start();
        String base = "http://127.0.0.1:" + keys.getAddress().getPort();
        var file = Files.createTempDirectory("trust").resolve("trust.json");
        registry.add("resource-as.trust-store-file", file::toString);
        registry.add("resource-as.trusted-idp-jwks-uri", () -> base + "/demo");
        registry.add("ACME_IDP_ISSUER", () -> AUTHSTACK);
        registry.add("ACME_IDP_JWKS_URI", () -> base + "/authstack");
        registry.add("FINANCE_TOOLS_GATEWAY_SECRET", () -> SECRET);
    }

    @AfterAll
    static void stop() {
        keys.stop(0);
    }

    private static RSAKey key(String id) throws Exception {
        var generator = KeyPairGenerator.getInstance("RSA");
        generator.initialize(2048);
        var pair = generator.generateKeyPair();
        return new RSAKey.Builder((RSAPublicKey) pair.getPublic()).privateKey(pair.getPrivate()).keyID(id).build();
    }

    private static void serve(String path, RSAKey key) {
        byte[] body = new JWKSet(key).toString().getBytes(StandardCharsets.UTF_8); // public keys only
        keys.createContext(path, exchange -> {
            exchange.getResponseHeaders().add("Content-Type", "application/json");
            exchange.sendResponseHeaders(200, body.length);
            exchange.getResponseBody().write(body);
            exchange.close();
        });
    }

    private static String idJag(String issuer, RSAKey key, String clientId, String resource, String scope, Object actor) throws Exception {
        var claims = new JWTClaimsSet.Builder().issuer(issuer).subject("erin").audience("https://auth.xaa.darkedges.com")
                .issueTime(new Date()).expirationTime(Date.from(Instant.now().plusSeconds(120))).jwtID(UUID.randomUUID().toString())
                .claim("client_id", clientId).claim("resource", resource).claim("scope", scope).claim("act", actor).build();
        var jwt = new SignedJWT(new JWSHeader.Builder(JWSAlgorithm.RS256).type(new JOSEObjectType("oauth-id-jag+jwt")).keyID(key.getKeyID()).build(), claims);
        jwt.sign(new RSASSASigner(key));
        return jwt.serialize();
    }

    private static String gatewayJag(String resource, String scope) throws Exception {
        return idJag(AUTHSTACK, authstackKey, GATEWAY, resource, scope, null);
    }

    private HttpResponse<String> redeem(String clientId, String secret, String assertion) throws Exception {
        String form = "grant_type=" + URLEncoder.encode("urn:ietf:params:oauth:grant-type:jwt-bearer", StandardCharsets.UTF_8) + "&assertion=" + assertion;
        var request = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + "/oauth2/token"))
                .header("Content-Type", "application/x-www-form-urlencoded")
                .header("Authorization", "Basic " + Base64.getEncoder().encodeToString((clientId + ":" + secret).getBytes(StandardCharsets.UTF_8)))
                .POST(HttpRequest.BodyPublishers.ofString(form)).build();
        return HttpClient.newHttpClient().send(request, HttpResponse.BodyHandlers.ofString());
    }

    private void refused(String clientId, String secret, String assertion, String error) throws Exception {
        var response = redeem(clientId, secret, assertion);
        assertThat(response.statusCode()).as(response.body()).isIn(400, 401);
        assertThat(response.body()).contains(error);
    }

    @Test
    void theGatewayGetsATokenForEachOfItsServers() throws Exception {
        for (var one : Map.of(CRM, "crm.read", TICKETS, "tickets.read tickets.write").entrySet()) {
            var response = redeem(GATEWAY, SECRET, gatewayJag(one.getKey(), one.getValue()));
            assertThat(response.statusCode()).as(response.body()).isEqualTo(200);
            var token = SignedJWT.parse(response.body().replaceAll(".*\"access_token\":\"([^\"]+)\".*", "$1"));
            assertThat(token.getJWTClaimsSet().getAudience()).containsExactly(one.getKey());
            assertThat(token.getJWTClaimsSet().getStringClaim("scope")).isEqualTo(one.getValue());
            assertThat(token.getJWTClaimsSet().getStringClaim("client_id")).isEqualTo(GATEWAY);
            assertThat(token.getJWTClaimsSet().getClaims()).doesNotContainKey("act");
        }
    }

    @Test
    void theAgentIsPassedOn() throws Exception {
        var response = redeem(GATEWAY, SECRET, idJag(AUTHSTACK, authstackKey, GATEWAY, CRM, "crm.read", Map.of("sub", AGENT)));
        var token = SignedJWT.parse(response.body().replaceAll(".*\"access_token\":\"([^\"]+)\".*", "$1"));
        assertThat(token.getJWTClaimsSet().getSubject()).isEqualTo("erin");
        assertThat(token.getJWTClaimsSet().getJSONObjectClaim("act")).isEqualTo(Map.of("sub", AGENT));
        for (Object actor : new Object[] {"agent", Map.of(), Map.of("sub", ""), Map.of("sub", "a", "act", "b"), List.of("a")}) {
            refused(GATEWAY, SECRET, idJag(AUTHSTACK, authstackKey, GATEWAY, CRM, "crm.read", actor), "invalid_grant");
        }
    }

    @Test
    void nobodyGetsMoreThanTheirList() throws Exception {
        refused(GATEWAY, SECRET, gatewayJag(SERVICES, "services.read"), "invalid_target");
        refused(GATEWAY, SECRET, gatewayJag("https://mcp.xaa.darkedges.com/mcp", "todos.read"), "invalid_target");
        refused(GATEWAY, SECRET, gatewayJag(CRM, "crm.read tickets.read"), "invalid_scope"); // allowed, but at the other server
        refused(GATEWAY, SECRET, idJag(AUTHSTACK, authstackKey, AGENT, CRM, "crm.read", null), "invalid_grant"); // somebody else's
    }

    @Test
    void theDemoIdentityProviderCannotVouchForAcmesClients() throws Exception {
        refused(GATEWAY, SECRET, idJag(DEMO_IDP, demoKey, GATEWAY, CRM, "crm.read", null), "invalid_grant");
        refused(GATEWAY, SECRET, idJag(AUTHSTACK, demoKey, GATEWAY, CRM, "crm.read", null), "invalid_grant"); // signed by the wrong key
        // The demo itself still works, and stays with its own servers.
        String todo = idJag(DEMO_IDP, demoKey, "xaa-resource-client", "https://mcp.xaa.darkedges.com/mcp", "todos.read", null);
        assertThat(redeem("xaa-resource-client", "secret", todo).statusCode()).isEqualTo(200);
        refused("xaa-resource-client", "secret", idJag(DEMO_IDP, demoKey, "xaa-resource-client", CRM, "crm.read", null), "invalid_target");
    }

    @Test
    void aClientNeedsItsOwnSecret() throws Exception {
        refused(GATEWAY, "secret", gatewayJag(CRM, "crm.read"), "invalid_client");
        assertThat(clients.findByClientId(GATEWAY)).isNotNull();
        assertThat(clients.findByClientId(AGENT)).as("no secret was set for it").isNull();
        refused(AGENT, SECRET, idJag(AUTHSTACK, authstackKey, AGENT, SERVICES, "services.read", null), "invalid_client");
    }
}
