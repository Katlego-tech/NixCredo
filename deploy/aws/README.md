# NixCredo on AWS

One CloudFormation stack (`stack.yml`) and one script (`scripts/deploy-aws.sh`). Default region is `eu-west-1`; set `AWS_REGION` or `STACK` (default `nixcredo`) to change it.

## What gets created

```mermaid
flowchart LR
  B[Browser] --> CF[CloudFront]
  CF -->|"/ and static files"| S3[(S3 site bucket)]
  CF -->|"/relay, /gateway/*, /health"| EC2[EC2 backend :8787]
  EC2 --> RPC[Avalanche Fuji RPC]
```

- A private S3 bucket for the built web app, reachable only through CloudFront.
- A CloudFront distribution. Paths without a file extension return `index.html`, so routes like `/shop` work. `/relay`, `/gateway/*` and `/health` go to the backend, uncached.
- One EC2 instance (t4g.small, Amazon Linux 2023, Node from nodejs.org with a checksum check) in the default VPC. Port 8787 is open only to CloudFront's origin-facing prefix list. There is no SSH and no key pair.
- A second private S3 bucket that holds backend tarballs.
- Gateway state is in `/var/lib/nixcredo` on the encrypted root volume, so it survives restarts but not instance replacement.

## Limits

Traffic from CloudFront to the EC2 instance is plain HTTP on port 8787; viewer to CloudFront is HTTPS. The simulator's PINs are synthetic demo values, so this is acceptable for the event but not for real customers. The later fix is CloudFront VPC origins or TLS on the instance. The instance's public DNS name changes if it is stopped and started (not on reboot), so after that, run `scripts/deploy-aws.sh up` again to update the CloudFront origin.

## Cost

Set `BUDGET_EMAIL=you@example.com` when running `up` to create a 5 USD monthly cost budget. It emails at 80% of actual spend and at 100% forecast. AWS Budgets is a us-east-1 service, but the resource is created from eu-west-1 through CloudFormation.

About 15 USD a month for the t4g.small plus its 16 GiB disk. S3 and CloudFront add a few cents at demo traffic.

## Commands

Run from the repo root, in this order:

```sh
scripts/deploy-aws.sh secrets --relayer backend/.env.aws --gateway backend/.env
HOSTED_RELAYER_ADDRESS=0x... scripts/deploy-aws.sh up
scripts/deploy-aws.sh status
```

`up` refuses a dirty tree or a HEAD that is not `origin/main` unless `ALLOW_BRANCH=1`. It deploys the stack, uploads the backend tarball, updates the instance, builds the web app with `VITE_BACKEND_URL` set to the CloudFront URL, syncs it to S3, invalidates the cache, and waits up to about three minutes for `/health` to return 200. Run it again to ship a new commit.

## Secrets

Use a fresh relayer key for AWS. Two processes sending from one wallet collide with "nonce too low", so never reuse the laptop relayer. Generate one with `cast wallet new`, fund its address with Fuji test AVAX, and put it in its own file as `RELAYER_PRIVATE_KEY=0x...`. The gateway key is the same one the laptop uses: the contract accepts one gateway and that key only signs. Store them with:

```sh
scripts/deploy-aws.sh secrets --relayer backend/.env.aws --gateway backend/.env
```

The backend refuses a relayer key that does not match `relayerAddress` in its config (`backend/src/config.ts`). So `up` writes `shared/config.aws.json` into the backend tarball, a copy of `shared/config.json` with `relayerAddress` set to `HOSTED_RELAYER_ADDRESS`, and the service reads it through `CONFIG_PATH`. The committed `shared/config.json` is not changed. If `HOSTED_RELAYER_ADDRESS` is unset, `up` falls back to the laptop relayer and warns.

`secrets <env-file>` is the shorthand for one file that holds both variables. It refuses if the two keys are equal.

`secrets` copies `RELAYER_PRIVATE_KEY` and `GATEWAY_PRIVATE_KEY` into SSM Parameter Store as SecureString values under `/nixcredo/`. Values are passed through a private temporary file, never on the command line, and are not printed. On each service start the instance fetches them, writes `/run/nixcredo/env` (mode 0600, root only) and systemd loads it. The values are not in the template, the tarball or the bucket.

## Shell and logs

```sh
aws ssm start-session --target <InstanceId>
journalctl -u nixcredo
```

`InstanceId` is in the `status` output.

## Teardown

```sh
scripts/deploy-aws.sh down
```

It asks you to type the stack name, empties both buckets and deletes the stack. The SSM parameters are kept; delete them with `aws ssm delete-parameters --names /nixcredo/RELAYER_PRIVATE_KEY /nixcredo/GATEWAY_PRIVATE_KEY`.
