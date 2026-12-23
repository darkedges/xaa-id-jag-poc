package com.darkedges.xaa.resourceserver.config;

import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.net.InetSocketAddress;
import java.util.ArrayList;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

class TrustRegistryClientTests {

    private final List<String> seen = new ArrayList<>();
    private HttpServer server;

    @BeforeEach
    void start() throws Exception {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/admin/trust", exchange -> {
            String authorization = exchange.getRequestHeaders().getFirst("Authorization");
            seen.add(String.valueOf(authorization));
            boolean allowed = "Bearer right".equals(authorization);
            byte[] body = (allowed ? "[{\"issuer\":\"https://idp.example\",\"jwksUri\":\"https://idp.example/jwks\"}]" : "").getBytes();
            exchange.sendResponseHeaders(allowed ? 200 : 401, allowed ? body.length : -1);
            exchange.getResponseBody().write(body);
            exchange.close();
        });
        server.start();
    }

    @AfterEach
    void stop() {
        server.stop(0);
    }

    private List<TrustRegistryClient.TrustedIssuer> fetch(String token) {
        return new TrustRegistryClient("http://127.0.0.1:" + server.getAddress().getPort(), token).fetchTrustedIssuers();
    }

    @Test
    void readsTheListWithTheToken() {
        assertThat(fetch("right")).singleElement().satisfies(one -> assertThat(one.issuer).isEqualTo("https://idp.example"));
        assertThat(seen).containsExactly("Bearer right");
    }

    @Test
    void trustsNobodyElseWithoutTheToken() {
        assertThat(fetch("")).isEmpty();
        assertThat(seen).isEmpty();
        assertThat(fetch("wrong")).isEmpty();
    }
}
