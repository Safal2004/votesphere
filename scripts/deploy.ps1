param(
  [Parameter(Mandatory = $true)] [string]$AccountId,
  [string]$Region = "ap-south-1",
  [string]$Cluster = "voting-eks",
  [string]$Tag = "v1"
)
$ErrorActionPreference = "Stop"
$Registry = "$AccountId.dkr.ecr.$Region.amazonaws.com"
aws ecr describe-repositories --repository-names votesphere-backend --region $Region 2>$null; if ($LASTEXITCODE) { aws ecr create-repository --repository-name votesphere-backend --region $Region }
aws ecr describe-repositories --repository-names votesphere-frontend --region $Region 2>$null; if ($LASTEXITCODE) { aws ecr create-repository --repository-name votesphere-frontend --region $Region }
aws ecr get-login-password --region $Region | docker login --username AWS --password-stdin $Registry
docker build -t votesphere-backend:$Tag ./backend
docker build -t votesphere-frontend:$Tag --build-arg VITE_API_URL=/api ./frontend
docker tag votesphere-backend:$Tag $Registry/votesphere-backend:$Tag; docker push $Registry/votesphere-backend:$Tag
docker tag votesphere-frontend:$Tag $Registry/votesphere-frontend:$Tag; docker push $Registry/votesphere-frontend:$Tag
kubectl apply -f k8s/namespace.yaml
kubectl apply -f k8s/mongodb-secret.yaml,k8s/mongodb-service.yaml,k8s/mongodb-statefulset.yaml,k8s/backend-configmap.yaml,k8s/backend-secret.yaml,k8s/backend-service.yaml,k8s/frontend-configmap.yaml,k8s/frontend-service.yaml
(Get-Content k8s/backend-deployment.yaml -Raw).Replace('<AWS_ACCOUNT_ID>', $AccountId).Replace(':latest', ":$Tag") | kubectl apply -f -
(Get-Content k8s/frontend-deployment.yaml -Raw).Replace('<AWS_ACCOUNT_ID>', $AccountId).Replace(':latest', ":$Tag") | kubectl apply -f -
kubectl rollout status statefulset/mongodb -n cloudchamp --timeout=10m
kubectl apply -f k8s/mongodb-init-job.yaml
kubectl wait --for=condition=complete job/mongodb-init-replica-set -n cloudchamp --timeout=5m
kubectl rollout status deployment/backend -n cloudchamp --timeout=5m; kubectl rollout status deployment/frontend -n cloudchamp --timeout=5m
kubectl get svc -n cloudchamp
