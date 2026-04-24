# xaa-id-jag Helm Chart

This chart deploys all XAA ID-JAG demo services into a single namespace and exposes them through Kubernetes Ingress host routing.

## Included services

- `idp-server` (9000)
- `resource-as` (9001)
- `resource-server` (9002)
- `app-web` (3000)

## Prerequisites

- Built container images for all services and pushed to a registry.
- Ingress controller installed (for example, `ingress-nginx`).

## Install

```bash
helm upgrade --install xaa-id-jag ./helm/xaa-id-jag \
  --namespace xaa-id-jag --create-namespace
```

## Build and push images to darkedges repo

From the repository root:

```bash
docker login
DOCKER_REPO=darkedges IMAGE_TAG=v1 docker compose build
DOCKER_REPO=darkedges IMAGE_TAG=v1 docker compose push
```

Then set the same tags in Helm values:

```bash
helm upgrade --install xaa-id-jag ./helm/xaa-id-jag \
  --namespace xaa-id-jag --create-namespace \
  --set services.idp-server.image.tag=v1 \
  --set services.resource-as.image.tag=v1 \
  --set services.resource-server.image.tag=v1 \
  --set services.app-web.image.tag=v1
```

## Private registry pull secrets

Option A: use an existing Kubernetes pull secret:

```bash
kubectl create secret docker-registry darkedges-registry \
  --namespace xaa-id-jag \
  --docker-server=https://index.docker.io/v1/ \
  --docker-username='<username>' \
  --docker-password='<password>'

helm upgrade --install xaa-id-jag ./helm/xaa-id-jag \
  --namespace xaa-id-jag --create-namespace \
  --set imagePullSecrets[0]=darkedges-registry
```

Option B: let Helm create the secret:

```bash
helm upgrade --install xaa-id-jag ./helm/xaa-id-jag \
  --namespace xaa-id-jag --create-namespace \
  --set registrySecret.create=true \
  --set registrySecret.name=darkedges-registry \
  --set-file registrySecret.dockerconfigjson=/path/to/.docker/config.json
```

## Common customizations

- Set image repositories/tags in `values.yaml` under `services.*.image`.
- Adjust ingress hosts in `values.yaml` under `ingress.hosts`.
- Set TLS in `values.yaml` under `ingress.tls`.
- Configure private image pulls with `imagePullSecrets` or `registrySecret`.
