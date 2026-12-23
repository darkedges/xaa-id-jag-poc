package com.darkedges.xaa.resourceas.config;

import org.springframework.boot.context.properties.ConfigurationProperties;

import java.util.List;
import java.util.Set;

/**
 * Configuration properties for the Resource Authorization Server.
 */
@ConfigurationProperties(prefix = "resource-as")
public class ResourceAsProperties {

    /** Which client may use what. A client without a secret is not registered. */
    private List<Client> clients = List.of();

    public List<Client> getClients() { return clients; }
    public void setClients(List<Client> value) { clients = value; }

    /** The client with this id, or null. */
    public Client client(String clientId) {
        return clients.stream().filter(one -> one.clientId().equals(clientId)).findFirst().orElse(null);
    }

    /**
     * @param issuer   the only identity provider whose ID-JAGs this client may redeem. Null means any on the trust list,
     *                 blank means that none was configured, and the client is not registered.
     * @param resources the first one is used when an ID-JAG names none
     */
    public record Client(String clientId, String clientSecret, String issuer, List<Resource> resources) {
        public Client {
            resources = resources == null ? List.of() : List.copyOf(resources);
        }

        public boolean usable() {
            return clientSecret != null && !clientSecret.isBlank() && (issuer == null || !issuer.isBlank()) && !resources.isEmpty();
        }

        public boolean mayUseIssuer(String wanted) {
            return issuer == null || issuer.equals(wanted);
        }

        public Resource resource(String uri) {
            return resources.stream().filter(one -> uri == null || one.uri().equals(uri)).findFirst().orElse(null);
        }
    }

    public record Resource(String uri, Set<String> scopes) {
        public Resource {
            scopes = scopes == null ? Set.of() : Set.copyOf(scopes);
        }
    }

    /** A second identity provider, trusted from the start: the one Acme's customers' agents come from. */
    private String acmeIdpIssuer;
    private String acmeIdpJwksUri;

    public String getAcmeIdpIssuer() { return acmeIdpIssuer; }
    public void setAcmeIdpIssuer(String value) { acmeIdpIssuer = value; }
    public String getAcmeIdpJwksUri() { return acmeIdpJwksUri; }
    public void setAcmeIdpJwksUri(String value) { acmeIdpJwksUri = value; }

    /** This server's issuer URI - embedded in the 'iss' of every issued access token. */
    private String issuer;

    /** Issuer URI of the trusted IDP - validated against the 'iss' claim of incoming ID-JAGs. */
    private String trustedIdpIssuer;

    /** JWKS URI of the trusted IDP - used to verify ID-JAG signatures. */
    private String trustedIdpJwksUri;

    /** File path where the trust registry is persisted across restarts. */
    private String trustStoreFile;

    public String getIssuer() {
        return issuer;
    }

    public void setIssuer(String issuer) {
        this.issuer = issuer;
    }

    public String getTrustedIdpIssuer() {
        return trustedIdpIssuer;
    }

    public void setTrustedIdpIssuer(String trustedIdpIssuer) {
        this.trustedIdpIssuer = trustedIdpIssuer;
    }

    public String getTrustedIdpJwksUri() {
        return trustedIdpJwksUri;
    }

    public void setTrustedIdpJwksUri(String trustedIdpJwksUri) {
        this.trustedIdpJwksUri = trustedIdpJwksUri;
    }

    public String getTrustStoreFile() {
        return trustStoreFile;
    }

    public void setTrustStoreFile(String trustStoreFile) {
        this.trustStoreFile = trustStoreFile;
    }
}
