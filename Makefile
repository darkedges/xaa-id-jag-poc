# Deploys to the xaa-id-jag release in the current Kubernetes context. Run `make` for the list.
RELEASE   := xaa-id-jag
NAMESPACE := xaa-id-jag
SERVICES  := idp-server resource-as resource-server app-web mcp-app
# These three run from the mcp-app image.
ACME      := acme-crm acme-tickets acme-services
# The clients' secrets, in the Kubernetes secret xaa-client-secrets.
SECRETS   := IDP_CLIENT_SECRET RESOURCE_CLIENT_SECRET FINANCE_TOOLS_GATEWAY_SECRET INVOICE_REVIEW_AGENT_SECRET
# The identity provider whose people and agents may use Acme's servers. Set it in local.mk, which is not committed. Empty: nobody.
ACME_IDP_ISSUER ?=
-include local.mk
TAG       := $(shell git rev-parse --short HEAD)

export DOCKER_REPO := darkedges
export IMAGE_TAG   := $(TAG)

.PHONY: help images secrets copy-trust-token copy-client-secret deploy check
help:
	@echo make images            build the five images, tagged with this commit
	@echo make secrets           make the missing secrets in Kubernetes, without printing them
	@echo make copy-trust-token  put that token on the clipboard, for the admin page
	@echo make copy-client-secret KEY=FINANCE_TOOLS_GATEWAY_SECRET   put a client secret on the clipboard
	@echo make deploy            build, make the missing secrets, and upgrade the release
	@echo make check             show that the public trust pages are closed

images:
	docker compose build $(SERVICES)

secrets:
	node scripts/cluster-secret.mjs create $(NAMESPACE) xaa-trust-admin token
	node scripts/cluster-secret.mjs create $(NAMESPACE) xaa-client-secrets $(SECRETS)

copy-trust-token:
	node scripts/cluster-secret.mjs copy $(NAMESPACE) xaa-trust-admin token

copy-client-secret:
	node scripts/cluster-secret.mjs copy $(NAMESPACE) xaa-client-secrets $(KEY)

deploy: images secrets
	helm upgrade $(RELEASE) ./helm/xaa-id-jag --namespace $(NAMESPACE) --set identity.acmeIdpIssuer=$(ACME_IDP_ISSUER) $(foreach s,$(SERVICES) $(ACME),--set services.$(s).image.tag=$(TAG))
	$(foreach s,$(SERVICES) $(ACME) kong,kubectl -n $(NAMESPACE) rollout status deployment/$(RELEASE)-$(s) --timeout=180s &&) echo All running
	$(MAKE) check

check:
	node scripts/check-trust-pages.mjs
