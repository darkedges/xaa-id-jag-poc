# Deploys to the xaa-id-jag release in the current Kubernetes context. Run `make` for the list.
RELEASE   := xaa-id-jag
NAMESPACE := xaa-id-jag
SERVICES  := idp-server resource-as resource-server app-web mcp-app
TAG       := $(shell git rev-parse --short HEAD)

export DOCKER_REPO := darkedges
export IMAGE_TAG   := $(TAG)

.PHONY: help images trust-token copy-trust-token deploy check
help:
	@echo make images            build the five images, tagged with this commit
	@echo make trust-token       make the trust pages' token in Kubernetes, once, without printing it
	@echo make copy-trust-token  put that token on the clipboard, for the admin page
	@echo make deploy            build, make the token if needed, and upgrade the release
	@echo make check             show that the public trust pages are closed

images:
	docker compose build $(SERVICES)

trust-token:
	node scripts/trust-token.mjs create $(NAMESPACE)

copy-trust-token:
	node scripts/trust-token.mjs copy $(NAMESPACE)

deploy: images trust-token
	helm upgrade $(RELEASE) ./helm/xaa-id-jag --namespace $(NAMESPACE) $(foreach s,$(SERVICES),--set services.$(s).image.tag=$(TAG))
	$(foreach s,$(SERVICES) kong,kubectl -n $(NAMESPACE) rollout status deployment/$(RELEASE)-$(s) --timeout=180s &&) echo All running
	$(MAKE) check

check:
	node scripts/check-trust-pages.mjs
