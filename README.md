# VoteSphere

VoteSphere is a programming language poll. Choose **Python, Java, JavaScript, Go, or C++** to see your vote reflected immediately in the totals and percentage bars. The page also fetches results every 15 seconds.

The React client saves your choice in `sessionStorage` and disables voting for the rest of that tab's session. The API accepts repeated submissions, so use this for informal polls where one vote per person is optional.

## Quick start with Docker Compose

Run these PowerShell commands from the repository root with Docker and the Compose plugin installed.

```powershell
docker compose up --build -d
docker compose ps
```

Open [VoteSphere](http://localhost:8080) once the services are ready. Nginx forwards `/api` requests to Express. Compose also exposes the [API](http://localhost:3000/api/results) directly on port 3000. MongoDB runs as a single instance on the Compose network.

To customize the ports or credentials, copy [.env.example](.env.example) to `.env` **before the first start**. Compose reads `FRONTEND_PORT`, `BACKEND_PORT`, `MONGO_ROOT_USERNAME`, and `MONGO_ROOT_PASSWORD`. The database name stays `votesphere` because Compose does not pass through `MONGO_DATABASE`.

Stop the services with `docker compose down`. The `mongo-data` volume retains votes and initialized credentials across restarts.

## Local development

Use Node.js 22, npm, and a running MongoDB instance. The default connection is `mongodb://localhost:27017/votesphere`. The Compose database has no published host port, so running the API outside Docker requires a separately reachable MongoDB instance.

```powershell
npm install
npm run install:all
npm run dev
```

Open [the Vite development server](http://localhost:5173). The root script starts both Vite and the Express API in watch mode.

| Setting | Default | Where to configure it |
| --- | --- | --- |
| `MONGO_URI` | `mongodb://localhost:27017/votesphere` | Backend connection string |
| `MONGO_DATABASE` | `votesphere` | Backend database selection, independent of the URI path |
| `PORT` | `3000` | Backend HTTP port |
| `CORS_ORIGIN` | `http://localhost:5173` | Browser origin allowed by Express |
| `VITE_API_URL` | `/api` | Frontend API base path or URL |

Set backend values in `backend/.env` and frontend values in `frontend/.env`, or export them in the shell before starting the servers. The Vite proxy targets port 3000. If you change the API port, update the proxy or point `VITE_API_URL` to the new address including `/api`.

### Tests and builds

```powershell
npm test
npm run build --prefix backend
npm run build --prefix frontend
```

The root test command runs the [backend tests](backend/src/app.test.ts) with Vitest, Supertest, and a temporary MongoDB instance. The first run may download a MongoDB binary. Each build writes to its package's `dist/` directory.

## HTTP API

| Request | Response |
| --- | --- |
| `GET /api/health` | Returns `{"status":"ok"}` without querying MongoDB |
| `GET /api/results` | Returns `totalVotes` and a `results` array with `language`, `votes`, and `percentage` for each option |
| `GET /api/languages` | Returns the same data as `/api/results` |
| `POST /api/vote` | Accepts a case-sensitive language name and returns updated results with HTTP 201. Unsupported names return HTTP 400 |

Check the API from PowerShell. The last command records one vote.

```powershell
$api = 'http://localhost:3000/api'
Invoke-RestMethod "$api/health"
(Invoke-RestMethod "$api/results").results
Invoke-RestMethod "$api/vote" -Method Post -ContentType 'application/json' -Body '{"language":"Python"}'
```

The [Express routes](backend/src/app.ts) initialize missing options at zero and use MongoDB's atomic `$inc` operation to count votes. A unique index on `language` keeps one document per option in the `votes` collection.

## Kubernetes on Amazon EKS

The [Kubernetes manifests](k8s/) deploy into the `cloudchamp` namespace.

```mermaid
flowchart LR
  Browser --> LB[Frontend LoadBalancer]
  LB --> UI[2 Nginx pods]
  UI -->|/api| API[Backend ClusterIP]
  API --> App[2 Express pods]
  App --> DB[3 MongoDB replica set members]
  DB --> Storage[One 5 GiB volume per member]
```

Nginx serves the React, TypeScript, and Tailwind CSS build. TanStack Query handles result fetching and vote updates. MongoDB 8 uses a StatefulSet and a headless Service for stable member addresses.

### Prepare the deployment

1. Configure Docker, AWS CLI, and kubectl for an existing EKS cluster. Verify that the cluster can provision load balancers and has a `gp3` StorageClass backed by the EBS CSI driver. Adjust `storageClassName` in [the StatefulSet](k8s/mongodb-statefulset.yaml) if needed.
2. Supply matching MongoDB credentials in the backend and MongoDB Secrets and generate a fresh replica set key. Keep real credentials out of version control.
3. Check the image paths in the [backend](k8s/backend-deployment.yaml) and [frontend](k8s/frontend-deployment.yaml) Deployments. Both currently specify a fixed ECR account and region. Replace the account number with the literal `<AWS_ACCOUNT_ID>` placeholder and set the region to match your target. Keep `:latest` so the script can substitute your tag.
4. Select and verify the kubectl context. The [PowerShell helper](scripts/deploy.ps1) uses the active context even when you pass `-Cluster`.

```powershell
$region = 'ap-south-1'
$cluster = 'voting-eks'
$account = aws sts get-caller-identity --query Account --output text
aws eks update-kubeconfig --region $region --name $cluster
kubectl config current-context
kubectl get storageclass
```

After checking the account and context, run the helper to create missing ECR repositories, build and push both images, apply the manifests, and initialize the replica set. Use a new image tag for each release.

```powershell
.\scripts\deploy.ps1 -AccountId $account -Region $region -Tag v1
```

### Verify the rollout

```powershell
kubectl get pods,services,pvc -n cloudchamp
kubectl logs job/mongodb-init-replica-set -n cloudchamp
kubectl logs deployment/backend -n cloudchamp
kubectl get service frontend -n cloudchamp -w
```

Expect two ready frontend pods, two ready backend pods, three MongoDB pods, and three bound volume claims. Open the frontend's external address over HTTP once the load balancer is ready.

- **Pending volumes** &mdash; Inspect `kubectl describe pvc data-mongodb-0 -n cloudchamp` for provisioning errors.
- **Backend connection failures** &mdash; Check the initialization job logs, replica set hostnames, and database credentials.
- **UI loads but results fail** &mdash; Check `/api/results` through the frontend and inspect `kubectl get endpoints backend -n cloudchamp` for ready API targets.

### Cleanup

Deleting the namespace removes **all resources in it** and may delete the backing EBS volumes depending on the storage reclaim policy. Check for other workloads and back up any votes you need before running this command.

```powershell
kubectl delete namespace cloudchamp
```
