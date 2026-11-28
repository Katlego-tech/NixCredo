#!/usr/bin/env bash
# Deploy NixCredo to AWS: one CloudFormation stack (deploy/aws/stack.yml).
# Run from the repo root.  Usage: scripts/deploy-aws.sh {secrets <env-file>|secrets --relayer <f> --gateway <f>|up|status|down|bootstrap-ci}
set -euo pipefail

export AWS_REGION="${AWS_REGION:-eu-west-1}"
export AWS_DEFAULT_REGION="$AWS_REGION"
STACK="${STACK:-nixcredo}"
TEMPLATE="deploy/aws/stack.yml"

die() { echo "error: $*" >&2; exit 1; }

[ -f "$TEMPLATE" ] || die "run this from the repo root ($TEMPLATE not found)"

output() {
  aws cloudformation describe-stacks --stack-name "$STACK" \
    --query "Stacks[0].Outputs[?OutputKey=='$1'].OutputValue | [0]" --output text
}

stack_exists() {
  aws cloudformation describe-stacks --stack-name "$STACK" >/dev/null 2>&1
}

# Print the value of VAR from FILE without echoing anything else (last match wins, quotes and CR stripped).
read_var() {
  sed -n "s/^$2=//p" "$1" | tail -n1 | tr -d '\r"'"'"
}

cmd_secrets() {
  local relayer_file="" gateway_file=""
  if [ "${1:-}" = "--relayer" ] || [ "${1:-}" = "--gateway" ]; then
    while [ $# -gt 0 ]; do
      case "$1" in
        --relayer) relayer_file="${2:-}"; shift 2 || die "--relayer needs a file" ;;
        --gateway) gateway_file="${2:-}"; shift 2 || die "--gateway needs a file" ;;
        *) die "usage: $0 secrets <env-file> | secrets --relayer <file> --gateway <file>" ;;
      esac
    done
  else
    [ $# -eq 1 ] || die "usage: $0 secrets <env-file> | secrets --relayer <file> --gateway <file>"
    relayer_file="$1"
    gateway_file="$1"
  fi
  [ -f "$relayer_file" ] || die "relayer file not found: $relayer_file"
  [ -f "$gateway_file" ] || die "gateway file not found: $gateway_file"

  # Read the two values without printing them.
  local relayer gateway
  relayer=$(read_var "$relayer_file" RELAYER_PRIVATE_KEY)
  gateway=$(read_var "$gateway_file" GATEWAY_PRIVATE_KEY)
  [ -n "$relayer" ] || die "RELAYER_PRIVATE_KEY is missing in $relayer_file"
  [ -n "$gateway" ] || die "GATEWAY_PRIVATE_KEY is missing in $gateway_file"
  [ "$relayer" != "$gateway" ] || die "RELAYER_PRIVATE_KEY and GATEWAY_PRIVATE_KEY must differ"

  umask 077
  local tmp
  tmp=$(mktemp -d)
  # shellcheck disable=SC2064
  trap "rm -rf '$tmp'" EXIT

  local name value
  for name in RELAYER_PRIVATE_KEY GATEWAY_PRIVATE_KEY; do
    if [ "$name" = RELAYER_PRIVATE_KEY ]; then value=$relayer; else value=$gateway; fi
    printf '%s' "$value" > "$tmp/value"
    aws ssm put-parameter --name "/nixcredo/$name" --type SecureString --overwrite \
      --value "file://$tmp/value" >/dev/null
    rm -f "$tmp/value"
    echo "stored /nixcredo/$name"
  done
}

check_params() {
  # Names only: this works without permission to read the secret values.
  local found
  found=$(aws ssm describe-parameters \
    --parameter-filters "Key=Name,Option=Equals,Values=/nixcredo/RELAYER_PRIVATE_KEY,/nixcredo/GATEWAY_PRIVATE_KEY" \
    --query 'length(Parameters)' --output text)
  [ "$found" = 2 ] || die "expected 2 SSM parameters (/nixcredo/RELAYER_PRIVATE_KEY, /nixcredo/GATEWAY_PRIVATE_KEY), found $found; run: $0 secrets ..."
  echo "found /nixcredo/RELAYER_PRIVATE_KEY and /nixcredo/GATEWAY_PRIVATE_KEY"
}

deploy_stack() {
  local key="$1" prefix_list
  prefix_list=$(aws ec2 describe-managed-prefix-lists \
    --filters Name=prefix-list-name,Values=com.amazonaws.global.cloudfront.origin-facing \
    --query 'PrefixLists[0].PrefixListId' --output text)
  [ -n "$prefix_list" ] && [ "$prefix_list" != None ] || die "CloudFront prefix list not found"
  local role_args=()
  if [ -n "${CFN_ROLE_ARN:-}" ]; then role_args=(--role-arn "$CFN_ROLE_ARN"); fi
  aws cloudformation deploy --stack-name "$STACK" --template-file "$TEMPLATE" \
    ${role_args[@]+"${role_args[@]}"} \
    --capabilities CAPABILITY_IAM --no-fail-on-empty-changeset \
    --parameter-overrides "ArtifactKey=$key" "CloudFrontPrefixListId=$prefix_list" "BudgetEmail=${BUDGET_EMAIL:-}"
}

run_update() {
  local instance="$1" key="$2" cid status
  echo "waiting for the instance to register with SSM"
  local i
  for i in $(seq 1 40); do
    if [ "$(aws ssm describe-instance-information \
      --filters "Key=InstanceIds,Values=$instance" \
      --query 'InstanceInformationList[0].PingStatus' --output text 2>/dev/null)" = Online ]; then
      break
    fi
    [ "$i" -lt 40 ] || die "instance $instance never came online in SSM"
    sleep 10
  done

  cid=$(aws ssm send-command --instance-ids "$instance" --document-name AWS-RunShellScript \
    --parameters "commands=[\"/usr/local/bin/nixcredo-update $key\"]" \
    --query Command.CommandId --output text)
  # npm ci on a fresh instance can outlast `aws ssm wait` (about 100 s), so poll for up to 10 minutes.
  for i in $(seq 1 60); do
    status=$(aws ssm get-command-invocation --command-id "$cid" --instance-id "$instance" \
      --query Status --output text 2>/dev/null || echo Pending)
    case "$status" in Pending|InProgress|Delayed) sleep 10 ;; *) break ;; esac
  done
  echo "nixcredo-update: $status"
  if [ "$status" != Success ]; then
    aws ssm get-command-invocation --command-id "$cid" --instance-id "$instance" \
      --query StandardErrorContent --output text >&2
    die "nixcredo-update failed"
  fi
}

check_health() {
  local url="$1" attempt code=000
  for attempt in $(seq 1 18); do
    code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 "$url/health" || true)
    echo "health $attempt/18: HTTP $code"
    if [ "$code" = 200 ]; then
      curl -s --max-time 10 "$url/health"; echo
      return 0
    fi
    sleep 10
  done
  return 1
}

cmd_up() {
  if [ -n "$(git status --porcelain)" ] && [ "${ALLOW_BRANCH:-}" != 1 ]; then
    die "working tree is not clean (set ALLOW_BRANCH=1 to override)"
  fi
  if [ "$(git rev-parse HEAD)" != "$(git rev-parse origin/main)" ] && [ "${ALLOW_BRANCH:-}" != 1 ]; then
    die "HEAD is not origin/main (set ALLOW_BRANCH=1 to deploy another commit)"
  fi

  check_params

  # Pass 1: infrastructure only (ArtifactKey=none means the instance skips the code pull).
  if ! stack_exists; then
    deploy_stack none
  fi

  local artifacts site instance sha key tmp
  artifacts=$(output ArtifactBucketName)
  sha=$(git rev-parse --short HEAD)
  key="backend-$sha.tar.gz"
  tmp=$(mktemp -d)
  # shellcheck disable=SC2064
  trap "rm -rf '$tmp'" EXIT
  # The backend refuses a relayer key that does not derive to config.relayerAddress
  # (backend/src/config.ts). The hosted copy uses its own relayer, so it gets its own config,
  # shared/config.aws.json, written here and never committed. CONFIG_PATH in the unit points at it.
  local relayer_address
  relayer_address="${HOSTED_RELAYER_ADDRESS:-$(git show HEAD:shared/config.json | jq -r .relayerAddress)}"
  [[ "$relayer_address" =~ ^0x[0-9a-fA-F]{40}$ ]] || die "HOSTED_RELAYER_ADDRESS is not an address: $relayer_address"
  [ -n "${HOSTED_RELAYER_ADDRESS:-}" ] \
    || echo "warning: HOSTED_RELAYER_ADDRESS unset; using the laptop relayer $relayer_address (do not run both at once)" >&2
  mkdir -p "$tmp/src"
  git archive HEAD backend/package.json backend/package-lock.json backend/tsconfig.json backend/src \
    shared/config.json shared/abi | tar -x -C "$tmp/src"
  git show HEAD:shared/config.json | jq --arg a "$relayer_address" '.relayerAddress = $a' \
    > "$tmp/src/shared/config.aws.json"
  tar -czf "$tmp/backend.tar.gz" -C "$tmp/src" backend shared
  aws s3 cp "$tmp/backend.tar.gz" "s3://$artifacts/$key"

  # Pass 2: point the stack at the tarball, then have the instance pull it.
  deploy_stack "$key"
  instance=$(output InstanceId)
  run_update "$instance" "$key"

  site=$(output SiteUrl)
  local bucket dist
  bucket=$(output SiteBucketName)
  dist=$(output DistributionId)

  npm --prefix web ci
  VITE_BACKEND_URL="$site" npm --prefix web run build
  aws s3 sync web/dist "s3://$bucket" --delete
  aws cloudfront create-invalidation --distribution-id "$dist" --paths '/*' >/dev/null
  echo "invalidation requested"

  if check_health "$site"; then
    echo "NixCredo is up: $site"
  else
    die "$site/health never returned 200 (try: aws ssm start-session --target $instance, then journalctl -u nixcredo)"
  fi
}

cmd_status() {
  stack_exists || die "stack $STACK does not exist in $AWS_REGION"
  aws cloudformation describe-stacks --stack-name "$STACK" \
    --query 'Stacks[0].Outputs[].[OutputKey,OutputValue]' --output text
  local site
  site=$(output SiteUrl)
  echo "GET $site/health"
  curl -s --max-time 10 -w '\nHTTP %{http_code}\n' "$site/health" || echo "request failed"
}

cmd_down() {
  stack_exists || die "stack $STACK does not exist in $AWS_REGION"
  local answer
  read -r -p "Type the stack name ($STACK) to delete it: " answer
  [ "$answer" = "$STACK" ] || die "confirmation did not match; nothing deleted"
  local bucket
  for bucket in "$(output SiteBucketName)" "$(output ArtifactBucketName)"; do
    echo "emptying s3://$bucket"
    aws s3 rm "s3://$bucket" --recursive >/dev/null
  done
  aws cloudformation delete-stack --stack-name "$STACK"
  aws cloudformation wait stack-delete-complete --stack-name "$STACK"
  echo "stack $STACK deleted. The SSM parameters /nixcredo/* were NOT deleted."
}

cmd_bootstrap_ci() {
  aws cloudformation deploy --stack-name "$STACK-github-deploy" \
    --template-file deploy/aws/github-deploy-role.yml \
    --capabilities CAPABILITY_IAM --no-fail-on-empty-changeset \
    --parameter-overrides "StackName=$STACK"
  aws cloudformation describe-stacks --stack-name "$STACK-github-deploy" \
    --query 'Stacks[0].Outputs[].[OutputKey,OutputValue]' --output text
}

case "${1:-}" in
  secrets) shift; cmd_secrets "$@" ;;
  up) cmd_up ;;
  bootstrap-ci) cmd_bootstrap_ci ;;
  status) cmd_status ;;
  down) cmd_down ;;
  *) echo "usage: $0 {secrets <env-file>|secrets --relayer <f> --gateway <f>|up|status|down|bootstrap-ci}" >&2; exit 2 ;;
esac
