# VoteSphere

VoteSphere is a compact cloud-native programming-language poll. It is deliberately small enough to explain in an interview while demonstrating containers, service discovery, a replicated stateful database, EBS-backed PVCs, probes, Secrets, ConfigMaps, and scalable stateless services.

```mermaid
flowchart LR
  U[Browser] --> LB[Frontend LoadBalancer]
  LB --> F[Frontend pods x2]
  F -->|/api proxy| B[Backend ClusterIP]
  B --> BE[Backend pods x2]
  BE --> RS[MongoDB replica set]
  RS --> M0[mongodb-0 + PVC/EBS]
  RS --> M1[mongodb-1 + PVC/EBS]
  RS --> M2[mongodb-2 + PVC/EBS]
```

## Stack and API

- React, Vite, TypeScript, Tailwind, and React Query
- Node.js, Express, TypeScript, MongoDB driver
- MongoDB 8 replica set, Docker, Docker Compose, and Kubernetes

`GET /api/health` returns `{ "status": "ok" }`. `GET /api/languages` and `GET /api/results` return counts and percentages. `POST /api/vote` accepts `{ "language": "Python" }`, validates against the five supported languages, and performs an atomic `$inc`. The browser records one selected language in `sessionStorage` to prevent accidental repeat clicks in that browser session; it is not an election-grade duplicate-vote safeguard.

## Run locally

Prerequisites: Node 22+ and a local MongoDB instance (or Docker).

```powershell
npm install
npm run install:all
$env:MONGO_URI="mongodb://localhost:27017/votesphere"
npm run dev
```

The Vite UI runs at `http://localhost:5173`; its dev proxy routes `/api` to port 3000. Copy `.env.example` to `.env` only if you need Compose overrides. The Docker option requires only Docker Desktop:

```powershell
docker compose up --build
curl http://localhost:3000/api/health
curl http://localhost:3000/api/results
curl -Method POST http://localhost:3000/api/vote -ContentType application/json -Body '{"language":"Python"}'
```

Open `http://localhost:8080`. The frontend Nginx container proxies `/api` internally to the backend, so the API stays private.

## Tests

```powershell
npm install --prefix backend
npm test --prefix backend
```

Tests cover health, initial results, valid atomic increments, and invalid-language validation. `mongodb-memory-server` downloads a MongoDB test binary on its first run.

## Kubernetes on EKS

All resources are in namespace `cloudchamp`. MongoDB is a three-pod StatefulSet behind a headless service. Its stable member DNS names are `mongodb-0.mongodb.cloudchamp.svc.cluster.local` through `mongodb-2...`. Each `data` PVC is dynamically provisioned by the EBS CSI-backed `gp3` StorageClass; no volume IDs are hard-coded.

Before applying, change the placeholder values in both `k8s/mongodb-secret.yaml` and `k8s/backend-secret.yaml` to the *same* strong password. Replace the replica-set key with a long random string. Secrets are deliberately examples, not production credentials. If your cluster uses another StorageClass, replace `gp3` in `k8s/mongodb-statefulset.yaml`.

Create ECR repositories, authenticate, build, push, and deploy with the included PowerShell helper (review it first):

```powershell
aws eks update-kubeconfig --region ap-south-1 --name voting-eks
.\scripts\deploy.ps1 -AccountId <AWS_ACCOUNT_ID> -Tag v1
```

Equivalent ECR setup commands are:

```powershell
aws ecr create-repository --repository-name votesphere-backend --region ap-south-1
aws ecr create-repository --repository-name votesphere-frontend --region ap-south-1
aws ecr get-login-password --region ap-south-1 | docker login --username AWS --password-stdin <AWS_ACCOUNT_ID>.dkr.ecr.ap-south-1.amazonaws.com
```

For a manual deploy, apply the namespace and supporting manifests first, substitute `<AWS_ACCOUNT_ID>` in both Deployment files with your ECR account id and image tag, then apply the Deployments. Apply `mongodb-init-job.yaml` after the StatefulSet is available. The Job runs `rs.initiate` once and is safe to retry.

```powershell
kubectl apply -f k8s/namespace.yaml
kubectl apply -f k8s/mongodb-secret.yaml,k8s/mongodb-service.yaml,k8s/mongodb-statefulset.yaml,k8s/backend-configmap.yaml,k8s/backend-secret.yaml,k8s/backend-service.yaml,k8s/frontend-configmap.yaml,k8s/frontend-service.yaml
kubectl rollout status statefulset/mongodb -n cloudchamp --timeout=10m
kubectl apply -f k8s/mongodb-init-job.yaml
kubectl wait --for=condition=complete job/mongodb-init-replica-set -n cloudchamp --timeout=5m
```

## Verify and troubleshoot

```powershell
kubectl get nodes
kubectl get pods -n cloudchamp
kubectl get deployments,services,statefulsets,pvc -n cloudchamp
kubectl get svc frontend -n cloudchamp -w
kubectl logs deployment/backend -n cloudchamp
kubectl describe pod mongodb-0 -n cloudchamp
kubectl logs job/mongodb-init-replica-set -n cloudchamp
```

Expected state: two `backend` and two `frontend` pods are `Running`; three `mongodb-*` pods are `Running`; three `data-mongodb-*` PVCs are `Bound`; the frontend service receives an external hostname/IP after AWS provisions its load balancer. Node names and external addresses vary, so they are not predictable. If PVCs stay Pending, check `kubectl get storageclass` and update `storageClassName`. If backend pods fail, verify the two Secret passwords match and inspect backend logs. If the public page cannot reach its API, verify the frontend ConfigMap is mounted and backend endpoints are ready.

Cleanup deletes Kubernetes resources and then EBS volumes according to the StorageClass reclaim policy—review it first:

```powershell
kubectl delete namespace cloudchamp
```

## Interview explanation

“VoteSphere separates the public UI from the private API. A LoadBalancer exposes only the frontend; Nginx proxies browser API calls to a ClusterIP backend service. Backend replicas use Kubernetes DNS to connect to all three members of a MongoDB replica set. MongoDB is stateful, so it uses a StatefulSet and a per-pod EBS PVC. Stateless UI and API replicas scale independently, while readiness and liveness probes keep traffic away from unhealthy pods. Sensitive values are in Secrets and non-sensitive settings in ConfigMaps.”

## Likely interview questions

1. **Why StatefulSet for MongoDB?** Stable identities, ordered persistent claims, and predictable replica-set hostnames.
2. **Why a headless service?** It exposes individual StatefulSet pod DNS records rather than load-balancing database connections.
3. **Why three MongoDB members?** A majority can elect a primary after one member fails.
4. **Why two backend replicas?** The API is stateless, so replicas give basic availability and horizontal scale.
5. **Why is MongoDB not public?** Only backend pods need it; limiting exposure reduces attack surface.
6. **How is storage persistent?** The EBS CSI driver dynamically binds one RWO EBS volume to each PVC.
7. **Why atomic `$inc`?** Concurrent vote requests cannot lose an increment.
8. **What is the primary database connection target?** The Mongo driver discovers the primary using all three replica-set DNS members.
9. **ConfigMap vs Secret?** ConfigMaps hold non-sensitive configuration; Secrets hold credentials and replica key material.
10. **Readiness vs liveness?** Readiness controls traffic eligibility; liveness restarts a stuck process.
11. **Why proxy `/api` through frontend?** The browser sees one origin, avoiding a public backend and simplifying CORS.
12. **How do you scale?** `kubectl scale deployment/backend --replicas=4`; database scaling requires replica-set capacity planning.
13. **How do you inspect a failing pod?** `kubectl describe pod` for events and `kubectl logs` for process output.
14. **What happens when a Mongo pod dies?** The replica set retains a majority and elects or continues with a primary; its EBS PVC reattaches on restart.
15. **Why resource requests and limits?** The scheduler can place workloads safely on two t3.small nodes and prevent one pod monopolizing them.
16. **How are images delivered?** Build locally or CI, tag and push to private ECR, then reference immutable tags in manifests.
17. **How would you improve secrets management?** Use External Secrets/Secrets Manager or sealed secrets, with rotation—not plain example manifests.
18. **What does client duplicate prevention do?** Disables another vote in the same session; it is intentionally not security enforcement.
19. **How would you monitor it?** Start with structured backend logs and Kubernetes events; add metrics only when operational requirements justify it.
20. **How would you make deploys safer?** Pin image digests, use CI tests and vulnerability scans, rolling-update controls, and a migration/backup plan.
