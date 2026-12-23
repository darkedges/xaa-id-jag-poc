package com.darkedges.xaa.resourceas.config;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.file.Files;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/** Who may read and change whose assertions this server accepts. Real requests to the running server. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class TrustAdminAccessTests {

    private static final String TOKEN = UUID.randomUUID().toString();
    private static final String ISSUER = "https://idp.xaa.darkedges.com";

    @DynamicPropertySource
    static void properties(DynamicPropertyRegistry registry) throws Exception {
        var file = Files.createTempDirectory("trust").resolve("trust.json");
        registry.add("resource-as.trust-admin-token", () -> TOKEN);
        registry.add("resource-as.trust-store-file", file::toString);
    }

    @LocalServerPort
    int port;

    @Autowired
    TrustRegistry trust;

    private HttpResponse<String> call(String method, String path, String authorization) throws Exception {
        var request = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + path))
                .header("Content-Type", "application/json").header("Origin", "https://app.xaa.darkedges.com")
                .method(method, HttpRequest.BodyPublishers.ofString("POST".equals(method) ? "{\"trustUrl\":\"http://127.0.0.1:1\"}" : ""));
        if (authorization != null) request.header("Authorization", authorization);
        if ("OPTIONS".equals(method)) request.header("Access-Control-Request-Method", "POST").header("Access-Control-Request-Headers", "authorization,content-type");
        return HttpClient.newHttpClient().send(request.build(), HttpResponse.BodyHandlers.ofString());
    }

    @Test
    void refusesEverybodyWithoutTheToken() throws Exception {
        for (String authorization : new String[] {null, "Bearer ", "Bearer wrong", "Bearer " + TOKEN + "x", TOKEN, "Basic " + TOKEN}) {
            for (String path : new String[] {"/admin/trust", "/admin/trust/", "/admin/trust?issuer=" + ISSUER, "//admin/trust", "/x/../admin/trust", "/admin;a=b/trust"}) {
                for (String method : new String[] {"GET", "POST", "DELETE"}) {
                    var response = call(method, path, authorization);
                    assertThat(response.statusCode()).as(method + " " + path).isIn(400, 401);
                    assertThat(response.body()).doesNotContain(ISSUER);
                }
            }
        }
        assertThat(trust.isTrusted(ISSUER)).isTrue();
    }

    @Test
    void letsTheAdministratorIn() throws Exception {
        assertThat(call("GET", "/admin/trust", "Bearer " + TOKEN)).satisfies(response -> {
            assertThat(response.statusCode()).isEqualTo(200);
            assertThat(response.body()).contains(ISSUER);
        });
        trust.addEntry("https://other.example", "https://other.example/jwks");
        assertThat(call("DELETE", "/admin/trust?issuer=https://other.example", "Bearer " + TOKEN).statusCode()).isEqualTo(200);
        assertThat(trust.isTrusted("https://other.example")).isFalse();
        // Past the check: refused by the controller because that address cannot be read.
        assertThat(call("POST", "/admin/trust", "Bearer " + TOKEN).body()).contains("Discovery lookup failed");
    }

    @Test
    void leavesTheRestAsItWas() throws Exception {
        assertThat(call("OPTIONS", "/admin/trust", null).statusCode()).isEqualTo(200); // the browser asks before it sends the token
        assertThat(call("GET", "/oauth2/jwks", null).statusCode()).isEqualTo(200);
        assertThat(call("GET", "/.well-known/openid-configuration", null).statusCode()).isEqualTo(200);
    }

    @Test
    void isClosedWithoutAUsableToken() {
        for (String configured : new String[] {null, "", "   ", "short"}) {
            assertThat(SecurityConfig.isAdministrator(configured, "Bearer " + (configured == null ? "" : configured))).isFalse();
        }
        assertThat(SecurityConfig.isAdministrator(TOKEN + "\n", "Bearer " + TOKEN)).isTrue();
    }
}
