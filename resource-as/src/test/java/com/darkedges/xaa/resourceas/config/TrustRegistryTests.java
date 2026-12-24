package com.darkedges.xaa.resourceas.config;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;

import static org.assertj.core.api.Assertions.assertThat;

/** Whose assertions this server accepts: what the settings say, with no way to change it from outside. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class TrustRegistryTests {

    private static final String DEMO = "https://idp.xaa.darkedges.com";
    private static final String ACME = "https://authstack.example/env/as";

    @LocalServerPort
    int port;

    @Autowired
    TrustRegistry trust;

    private int status(String method, String path) throws Exception {
        var request = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + path))
                .header("Content-Type", "application/json").header("Authorization", "Bearer " + "x".repeat(40))
                .method(method, HttpRequest.BodyPublishers.ofString("{\"trustUrl\":\"https://other.example\"}")).build();
        return HttpClient.newHttpClient().send(request, HttpResponse.BodyHandlers.discarding()).statusCode();
    }

    private static TrustRegistry with(String acmeIssuer, String acmeKeys) {
        var settings = new ResourceAsProperties();
        settings.setTrustedIdpIssuer(DEMO);
        settings.setTrustedIdpJwksUri(DEMO + "/oauth2/jwks");
        settings.setAcmeIdpIssuer(acmeIssuer);
        settings.setAcmeIdpJwksUri(acmeKeys);
        return new TrustRegistry(settings);
    }

    @Test
    void trustsWhatTheSettingsSayAndNobodyElse() {
        var both = with(ACME, ACME + "/jwks");
        assertThat(both.findDecoder(DEMO)).isPresent();
        assertThat(both.findDecoder(ACME)).isPresent();
        for (String other : new String[] {"https://other.example", ACME + "/", "", null}) {
            assertThat(both.isTrusted(other)).isFalse();
            assertThat(both.findDecoder(other)).isEmpty();
        }
    }

    @Test
    void aProviderWithoutIssuerOrKeysIsNotTrusted() {
        assertThat(with(ACME, "").isTrusted(ACME)).isFalse();
        assertThat(with("", ACME + "/jwks").isTrusted("")).isFalse();
        assertThat(with(null, null).isTrusted(DEMO)).isTrue();
    }

    @Test
    void thereIsNoPageToChangeIt() throws Exception {
        for (String method : new String[] {"GET", "POST", "DELETE"}) {
            assertThat(status(method, "/admin/trust?issuer=" + DEMO)).as(method).isEqualTo(404);
        }
        assertThat(trust.isTrusted(DEMO)).isTrue();
        assertThat(trust.isTrusted("https://other.example")).isFalse();
        assertThat(status("GET", "/oauth2/jwks")).isEqualTo(200);
    }
}
