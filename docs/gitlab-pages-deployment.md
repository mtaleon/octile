# GitLab Pages Deployment Guide

## Context

This document provides comprehensive documentation for deploying Octile to GitLab Pages via GitHub Actions. It covers the setup process, troubleshooting common issues with secrets, and lessons learned from historical deployment problems.

**Why GitLab Pages + GitHub Actions?**
- Primary hosting: `https://app.octile.eu.cc/` via GitLab Pages
- Legacy hosting: `https://mtaleon.github.io/octile/` via GitHub Pages (still works)
- CI/CD: GitHub Actions (source on GitHub, deploy to both)
- Workflow: Push to main → build → deploy to GitLab + GitHub simultaneously

---

## Architecture Overview

### Deployment Flow

```
GitHub main branch (src/**)
    ↓
GitHub Actions (.github/workflows/deploy-gitlab.yml)
    ↓
./scripts/build.sh → dist/web/
    ↓
./scripts/verify-bundle.sh (validation)
    ↓
├─→ GitLab repo (main branch)
│   └─→ GitLab CI (.gitlab-ci.yml auto-generated)
│       └─→ GitLab Pages (https://app.octile.eu.cc/)
│
└─→ GitHub repo (gh-pages branch)
    └─→ GitHub Pages (https://mtaleon.github.io/octile/)
```

### Key Components

**Source Repository**: `github.com/mtaleon/octile` (GitHub, main branch)
**Target Repository**: `gitlab.com/octileapp/octileapp.gitlab.io` (GitLab, main branch)
**Workflow File**: `.github/workflows/deploy-gitlab.yml`
**Build Scripts**: `scripts/build.sh`, `scripts/verify-bundle.sh`
**Output Directory**: `dist/web/` (single source of truth for all deployable assets)

---

## Setup: Creating GitLab Pages Deployment

### Step 1: Create GitLab Repository

1. Go to GitLab.com and create a new project
2. Choose **Blank project**
3. Name: `octileapp.gitlab.io` (or `<username>.gitlab.io`)
4. Visibility: **Public** (required for GitLab Pages on free tier)
5. Initialize with README: **No** (we'll push from CI)
6. Create project

**Result**: Repository at `gitlab.com/octileapp/octileapp.gitlab.io`

### Step 2: Create GitLab Deploy Token (Project Access Token)

**Why**: GitHub Actions needs write access to push to GitLab repository.

**Steps**:
1. In GitLab project, go to **Settings** → **Access Tokens**
2. Click **Add new token**
3. Configure token:
   - **Token name**: `github-actions-deploy` (this exact name matters for URL auth)
   - **Expiration date**: 1 year from now (GitLab requires expiration)
   - **Select a role**: **Maintainer** (needs write access)
   - **Select scopes**:
     - ✅ `write_repository` (push commits)
     - ✅ `read_repository` (optional, for verification)
4. Click **Create project access token**
5. **IMPORTANT**: Copy the token immediately (shown only once)

**Token Format**: `glpat-xxxxxxxxxxxxxxxxxxxx` (20 chars after prefix)

### Step 3: Add Secrets to GitHub Repository

**Why**: Workflow needs credentials to push to GitLab.

**Steps**:
1. In GitHub repo, go to **Settings** → **Secrets and variables** → **Actions**
2. Click **New repository secret**
3. Add **GITLAB_DEPLOY_TOKEN**:
   - **Name**: `GITLAB_DEPLOY_TOKEN`
   - **Secret**: `glpat-xxxxxxxxxxxxxxxxxxxx` (paste the token from Step 2)
   - Click **Add secret**
4. Add **GITLAB_REPO_URL**:
   - **Name**: `GITLAB_REPO_URL`
   - **Secret**: `gitlab.com/octileapp/octileapp.gitlab.io.git` (NO `https://` prefix)
   - Click **Add secret**
5. Add **GH_PAGES_TOKEN** (optional, for GitHub Pages dual deploy):
   - **Name**: `GH_PAGES_TOKEN`
   - **Secret**: GitHub Personal Access Token with `repo` scope
   - Required if `gh-pages` branch has protection rules

**Secret Summary**:
```
GITLAB_DEPLOY_TOKEN = glpat-xxxxxxxxxxxxxxxxxxxx
GITLAB_REPO_URL = gitlab.com/octileapp/octileapp.gitlab.io.git
GH_PAGES_TOKEN = ghp_xxxxxxxxxxxxxxxxxxxx (optional)
```

### Step 4: Verify Workflow Configuration

Check `.github/workflows/deploy-gitlab.yml`:

```yaml
- name: Push to GitLab
  env:
    GITLAB_TOKEN: ${{ secrets.GITLAB_DEPLOY_TOKEN }}
    GITLAB_REPO: ${{ secrets.GITLAB_REPO_URL }}
  run: |
    cd _deploy
    git init
    git config user.name "GitHub Actions"
    git config user.email "actions@github.com"
    git add -A
    git commit -m "Deploy from GitHub $(date -u +%Y-%m-%dT%H:%M:%SZ)"
    git push --force "https://github-actions-deploy:${GITLAB_TOKEN}@${GITLAB_REPO}" HEAD:main
```

**Key Details**:
- Token name in URL must match GitLab token: `github-actions-deploy:TOKEN@gitlab.com/...`
- `--force` push to overwrite GitLab main branch (safe, it's deploy-only)
- Repo URL format: `gitlab.com/user/repo.git` (no scheme, added in push command)

### Step 5: Trigger First Deploy

1. Make a change to `src/**` (e.g., add comment)
2. Commit and push to `main` branch
3. Go to **Actions** tab in GitHub
4. Watch **Deploy to GitLab Pages** workflow run
5. Check workflow logs for success/errors

**Expected Success Logs**:
```
✓ Build web bundle
✓ Verify bundle
✓ Prepare deploy directory
✓ Push to GitLab
  remote: To create a merge request for main, visit:
  remote:   https://gitlab.com/octileapp/octileapp.gitlab.io/-/merge_requests/new?merge_request[source_branch]=main
  To gitlab.com/octileapp/octileapp.gitlab.io.git
   + abc1234...def5678 HEAD -> main (forced update)
✓ Deploy to GitHub Pages
```

### Step 6: Configure GitLab Pages

**Automatic**: GitLab detects `.gitlab-ci.yml` in pushed repo and auto-runs Pages job.

**Manual Check**:
1. Go to GitLab project → **Deploy** → **Pages**
2. Wait for pipeline to finish (green checkmark)
3. Find Pages URL: `https://octileapp.gitlab.io/` or custom domain

**Custom Domain Setup** (optional):
1. In GitLab, go to **Settings** → **Pages**
2. Click **New Domain**
3. Add domain: `app.octile.eu.cc`
4. Verify with DNS TXT record (GitLab provides value)
5. Add DNS A record: `35.185.44.232` (GitLab Pages IP)
6. Wait for SSL certificate (auto via Let's Encrypt)

---

## Q&A: Common Problems with GitLab Secrets

### Q1: Authentication Failed - "remote: HTTP Basic: Access denied"

**Symptom**:
```
remote: HTTP Basic: Access denied
fatal: Authentication failed for 'https://gitlab.com/...'
```

**Root Causes**:
1. **Wrong token format in URL**: Must use `username:token@` format
2. **Token username mismatch**: Username in URL must match token name in GitLab
3. **Expired token**: GitLab tokens expire (check expiration date)
4. **Insufficient permissions**: Token needs `write_repository` scope

**Solution**:
```bash
# WRONG (old OAuth2 format, deprecated)
git push --force "https://oauth2:${GITLAB_TOKEN}@${GITLAB_REPO}" HEAD:main

# CORRECT (project access token format)
git push --force "https://github-actions-deploy:${GITLAB_TOKEN}@${GITLAB_REPO}" HEAD:main
```

**Historical Fix**: Commit `fe56f1b` changed `oauth2` to `github-actions-deploy`

**How to Fix**:
1. Go to GitLab → Settings → Access Tokens
2. Find token named `github-actions-deploy`
3. If missing or different name, create new token with that exact name
4. Update GitHub secret `GITLAB_DEPLOY_TOKEN` with new token

---

### Q2: Rate Limit or "Failed to push some refs"

**Symptom**:
```
! [rejected]        HEAD -> main (fetch first)
error: failed to push some refs to 'https://gitlab.com/...'
```

**Root Causes**:
1. **Not using `--force`**: GitLab main branch might have diverged
2. **Large file in history**: Exceeds GitLab's size limit
3. **Concurrent pushes**: Two workflow runs pushing simultaneously

**Solution**:
- Use `--force` (safe for deploy-only repos)
- GitLab main branch is ephemeral (rewritten every deploy)
- If repo grows too large, delete and recreate GitLab project

**Historical Context**: Initial workflow missing `--force`, failed when history diverged

---

### Q3: Secret Not Found - "GITLAB_TOKEN: unbound variable"

**Symptom**:
```
Error: GITLAB_TOKEN: unbound variable
```

**Root Causes**:
1. **Secret name mismatch**: GitHub secret vs workflow variable name
2. **Secret not set**: Forgot to add secret in GitHub settings
3. **Typo in secret name**: `GITLAB_DEPLOY_TOKEN` vs `GITLAB_TOKEN`

**Solution**:
1. Check workflow YAML: `${{ secrets.GITLAB_DEPLOY_TOKEN }}`
2. Check GitHub secrets: Settings → Secrets → Actions
3. Ensure exact name match (case-sensitive)

**Debugging**:
```yaml
# Add temporary debug step (DO NOT merge to main)
- name: Debug secrets
  run: |
    echo "Token set: ${{ secrets.GITLAB_DEPLOY_TOKEN != '' }}"
    echo "Repo set: ${{ secrets.GITLAB_REPO_URL != '' }}"
```

---

### Q4: 404 Not Found - GitLab Pages URL Returns 404

**Symptom**:
- GitHub Actions succeeds
- GitLab pipeline succeeds
- But `https://octileapp.gitlab.io/` shows 404

**Root Causes**:
1. **Missing `public/` directory**: GitLab Pages serves from `public/` folder only
2. **Missing `.gitlab-ci.yml`**: GitLab doesn't know to run Pages job
3. **Wrong artifact path**: `.gitlab-ci.yml` points to wrong directory
4. **Pages not enabled**: Free tier requires public repo

**Solution**:
Ensure deploy prep creates correct structure:
```bash
_deploy/
├── .gitlab-ci.yml          # Pages job config
└── public/                 # GitLab serves from here
    ├── index.html
    ├── app.min.js
    ├── style.css
    └── ...
```

**Historical Fix**: Commit `fe56f1b` added `public/` subdirectory + `.gitlab-ci.yml` generation

**`.gitlab-ci.yml` Content**:
```yaml
pages:
  stage: deploy
  script:
    - echo "Deploying"
  artifacts:
    paths:
      - public
```

---

### Q5: GitHub Pages Token Error - "refusing to allow a Personal Access Token"

**Symptom**:
```
Error: refusing to allow a Personal Access Token to create or update workflow
```

**Root Causes**:
1. **Branch protection on `gh-pages`**: Requires signed commits or status checks
2. **Using `GITHUB_TOKEN` instead of PAT**: Default token can't bypass protection
3. **Workflow triggered by another workflow**: GitHub blocks cascade deploys

**Solution**:
1. Use Personal Access Token (PAT) instead of `GITHUB_TOKEN`:
   ```yaml
   personal_token: ${{ secrets.GH_PAGES_TOKEN }}  # NOT github_token
   ```
2. Create PAT: GitHub → Settings → Developer Settings → Personal Access Tokens → Tokens (classic)
   - Scopes: `repo` (full control)
   - Expiration: 1 year
3. Add to GitHub secrets as `GH_PAGES_TOKEN`

**Historical Fix**: Commit `db008fa` changed `github_token` to `personal_token`

---

### Q6: Workflow Triggers Infinite Loop

**Symptom**:
- Deploy workflow runs
- Triggers itself again
- Runs again
- Infinite loop until rate limited

**Root Causes**:
1. **Workflow pushes to `main` and triggers on `main` push**: Creates loop
2. **Config file in trigger paths**: Workflow updates `config.json`, triggers itself
3. **gh-pages push triggers workflow**: Old workflows triggered on any push

**Solution**:
1. **Use `paths` filter** to exclude self-triggering files:
   ```yaml
   on:
     push:
       branches: [main]
       paths:
         - 'src/**'           # Trigger on source changes only
         - 'scripts/**'
         - '.github/workflows/deploy-gitlab.yml'
     paths-ignore:
       - '*.md'               # Ignore docs
       - 'android/**'         # Ignore mobile
   ```

2. **Don't trigger on `gh-pages`**: Deploy branches should not trigger workflows

**Historical Fixes**:
- Commit `8d44b2f`: Removed `gh-pages` from trigger branches
- Commit `70ae863`: Removed `config.json` from trigger paths

---

### Q7: Permission Denied - "Resource not accessible by integration"

**Symptom**:
```
Error: Resource not accessible by integration
```

**Root Causes**:
1. **Missing `permissions` in workflow**: GitHub Actions needs explicit write permission
2. **Default `GITHUB_TOKEN` too restrictive**: Read-only by default in some orgs
3. **Branch protection requires admin**: Token doesn't have admin rights

**Solution**:
Add `permissions` to workflow:
```yaml
permissions:
  contents: write  # Required to push to gh-pages
```

**Historical Fix**: Commit `6bdb21e` added `contents: write` permission

---

## Historical Problems & Resolutions

### Problem 1: Wrong GitLab Pages Directory Structure

**Commit**: `fe56f1b` (2026-04-03)

**Original Issue**:
- Deployed files to root of GitLab repo
- GitLab Pages expects files in `public/` subdirectory
- Result: 404 on GitLab Pages URL

**Symptoms**:
```
GitLab repo structure (WRONG):
├── .gitlab-ci.yml
├── index.html          ← GitLab ignores these
├── app.min.js
└── ...
```

**Root Cause**: GitLab Pages convention requires `public/` folder

**Fix Applied**:
```bash
# Before
mkdir -p _deploy
cp index.html app.min.js ... _deploy/

# After
mkdir -p _deploy/public
cp index.html app.min.js ... _deploy/public/
```

**Takeaway**: Always put GitLab Pages assets in `public/` subdirectory

---

### Problem 2: Missing `.gitlab-ci.yml` File

**Commit**: `fe56f1b` (2026-04-03)

**Original Issue**:
- Pushed files to GitLab, but Pages didn't deploy
- GitLab pipeline didn't run automatically

**Root Cause**: GitLab needs `.gitlab-ci.yml` to know what to do

**Fix Applied**:
```bash
# Generate .gitlab-ci.yml in _deploy/ root
printf 'pages:\n  stage: deploy\n  script:\n    - echo "Deploying"\n  artifacts:\n    paths:\n      - public\n' > _deploy/.gitlab-ci.yml
```

**Why `printf` instead of `cat << EOF`**: Heredoc syntax issues in GitHub Actions YAML

**Commit**: `1d5cc49` (2026-04-03) later fixed heredoc escaping

**Takeaway**: GitLab Pages requires minimal `.gitlab-ci.yml` with `pages` job

---

### Problem 3: OAuth2 Authentication Deprecated

**Commit**: `fe56f1b` (2026-04-03)

**Original Issue**:
```
remote: HTTP Basic: Access denied
fatal: Authentication failed
```

**Root Cause**: GitLab deprecated `oauth2:TOKEN` format for project access tokens

**Fix Applied**:
```bash
# Before (BROKEN)
git push --force "https://oauth2:${GITLAB_TOKEN}@${GITLAB_REPO}" HEAD:main

# After (WORKING)
git push --force "https://github-actions-deploy:${GITLAB_TOKEN}@${GITLAB_REPO}" HEAD:main
```

**Key Insight**: Token username in URL must match token name created in GitLab

**Takeaway**: Use project access token name as username in Git URL

---

### Problem 4: Branch Protection Blocks GitHub Pages Deploy

**Commit**: `db008fa` (2026-04-06)

**Original Issue**:
```
Error: refusing to allow a Personal Access Token to create or update workflow
```

**Root Cause**: `gh-pages` branch had protection rules requiring status checks

**Fix Applied**:
```yaml
# Before (BROKEN)
uses: peaceiris/actions-gh-pages@v4
with:
  github_token: ${{ secrets.GITHUB_TOKEN }}  # Can't bypass protection

# After (WORKING)
uses: peaceiris/actions-gh-pages@v4
with:
  personal_token: ${{ secrets.GH_PAGES_TOKEN }}  # Bypasses protection
```

**Additional Setup**: Create PAT with `repo` scope, add as GitHub secret

**Takeaway**: Use PAT for protected branch pushes, not default `GITHUB_TOKEN`

---

### Problem 5: Missing Write Permissions

**Commit**: `6bdb21e` (2026-04-06)

**Original Issue**:
```
Error: Resource not accessible by integration
```

**Root Cause**: GitHub Actions defaults to read-only `GITHUB_TOKEN` for some orgs

**Fix Applied**:
```yaml
# Add to workflow root
permissions:
  contents: write
```

**Takeaway**: Always explicitly grant `contents: write` for deploy workflows

---

### Problem 6: Workflow Trigger Loop

**Commit**: `8d44b2f` (2026-04-06)

**Original Issue**:
- Deploy workflow pushes to `gh-pages`
- Workflow configured to trigger on any push
- Creates infinite loop

**Fix Applied**:
```yaml
# Before (BROKEN)
on:
  push:
    branches: [main, gh-pages]  # gh-pages triggers itself!

# After (WORKING)
on:
  push:
    branches: [main]  # Only main triggers deploy
```

**Takeaway**: Deploy branches should never trigger their own workflows

---

### Problem 7: Config Changes Trigger Loop

**Commit**: `70ae863` (Earlier)

**Original Issue**:
- Workflow updates `config.json` dynamically
- `config.json` in trigger paths
- Every deploy triggers itself

**Fix Applied**:
```yaml
on:
  push:
    branches: [main]
    paths:
      - 'src/**'       # Source code only
      - 'scripts/**'
      # config.json removed from here
```

**Takeaway**: Exclude dynamically-updated files from trigger paths

---

### Problem 8: Unified Build Pipeline Migration

**Commit**: `c5f2255` (2026-04-06)

**Original Issue**:
- Manual file lists in every deploy script (Android, iOS, CI, OTA)
- Files added to root but not copied to deploy
- Build outputs mixed with source files

**Root Cause**: No single source of truth for deployable assets

**Fix Applied**:
1. Created `dist/web/` as build output directory
2. Created `scripts/web-bundle-manifest.txt` as source of truth
3. Updated `build.sh` to output to `dist/web/`
4. Updated deploy scripts to read from `dist/web/`
5. Added `verify-bundle.sh` to validate manifest before deploy

**Benefits**:
- All platforms deploy identical assets
- CI can verify bundle completeness
- Clean separation of source vs build artifacts
- `.gitignore` can ignore `dist/` and `app.min.js`

**Takeaway**: Use dedicated build output directory and manifest-driven deploys

---

## Critical Files Reference

### Workflow File
- `.github/workflows/deploy-gitlab.yml` - Main deployment workflow

### Build Scripts
- `scripts/build.sh` - Concatenates `src/js/*.js` → `app.js` → minifies → `app.min.js`, copies `src/web/*` → `dist/web/`
- `scripts/verify-bundle.sh` - Validates `dist/web/` against `scripts/web-bundle-manifest.txt`
- `scripts/web-bundle-manifest.txt` - Source of truth for deployable files

### Deploy Targets
- GitLab repo: `gitlab.com/octileapp/octileapp.gitlab.io` (main branch → public/)
- GitHub repo: `github.com/mtaleon/octile` (gh-pages branch)

### Source Assets
- `src/js/*.js` - JavaScript modules (12 files)
- `src/web/*` - HTML, CSS, JSON, icons, etc.

### Build Output
- `dist/web/` - Complete deployable bundle (gitignored)

---

## Deployment Checklist

Before deploying changes:

- [ ] Run `./scripts/build.sh` locally
- [ ] Run `./scripts/verify-bundle.sh` to validate bundle
- [ ] Check `dist/web/` contains all expected files
- [ ] Test locally: `./scripts/build.sh --serve` → http://localhost:8371
- [ ] Commit source changes (`src/**`)
- [ ] Push to `main` branch
- [ ] Monitor GitHub Actions workflow
- [ ] Verify GitLab pipeline succeeds
- [ ] Test deployed site: https://app.octile.eu.cc/
- [ ] Test legacy site: https://mtaleon.github.io/octile/ (optional)

---

## Rollback Procedure

If deployment breaks production:

1. **Revert commit**:
   ```bash
   git revert HEAD
   git push origin main
   ```
   GitHub Actions will auto-deploy reverted version

2. **Manual hotfix** (if CI broken):
   ```bash
   # Build last known good version
   git checkout <good-commit>
   ./scripts/build.sh

   # Manual push to GitLab
   cd dist/web
   mkdir -p _tmp/public
   cp -r * _tmp/public/
   printf 'pages:\n  stage: deploy\n  script:\n    - echo "Hotfix"\n  artifacts:\n    paths:\n      - public\n' > _tmp/.gitlab-ci.yml
   cd _tmp
   git init
   git add -A
   git commit -m "Hotfix rollback"
   git push --force "https://github-actions-deploy:TOKEN@gitlab.com/octileapp/octileapp.gitlab.io.git" HEAD:main
   ```

3. **DNS failover** (extreme case):
   - Change `app.octile.eu.cc` A record to GitHub Pages IP
   - GitHub Pages fallback: `185.199.108.153`

**Expected Recovery Time**: 3-5 minutes (CI auto-deploy)

---

## Testing Deployment Locally

### Test Build Output

```bash
# Build
./scripts/build.sh

# Verify bundle
./scripts/verify-bundle.sh

# Expected output:
# ✓ All 19 required files present
# ✓ Bundle verification passed
```

### Test Local Server

```bash
# Serve on localhost:8371
./scripts/build.sh --serve

# Or manually
cd dist/web
python3 -m http.server 8371
```

### Test GitLab Structure

```bash
# Simulate GitLab deploy structure
mkdir -p _test_deploy/public
cp -r dist/web/* _test_deploy/public/
printf 'pages:\n  stage: deploy\n  script:\n    - echo "Test"\n  artifacts:\n    paths:\n      - public\n' > _test_deploy/.gitlab-ci.yml

# Inspect structure
tree _test_deploy/
# _test_deploy/
# ├── .gitlab-ci.yml
# └── public/
#     ├── index.html
#     ├── app.min.js
#     └── ...
```

---

## Advanced: Custom Domain Setup

### Prerequisites
- Own domain (e.g., `octile.eu.cc`)
- Access to DNS provider

### Steps

1. **Add Domain to GitLab**:
   - GitLab project → Settings → Pages
   - Click "New Domain"
   - Enter: `app.octile.eu.cc`
   - GitLab provides TXT record for verification

2. **Configure DNS**:
   ```
   # Verification (temporary, for setup only)
   TXT _gitlab-pages-verification-code.app.octile.eu.cc = "gitlab-pages-verification-code=abc123"

   # Production (keep forever)
   A app.octile.eu.cc = 35.185.44.232  # GitLab Pages IP
   AAAA app.octile.eu.cc = 2600:1f18:2148:bc01:7bf4:b862:c2f9:4e5  # IPv6 (optional)
   ```

3. **Wait for SSL**:
   - GitLab auto-provisions Let's Encrypt certificate
   - Takes 5-30 minutes
   - Check status: Settings → Pages → Domains → (domain) → Details

4. **Test**:
   ```bash
   curl -I https://app.octile.eu.cc/
   # HTTP/2 200
   # content-type: text/html
   ```

### Troubleshooting Custom Domain

**SSL Certificate Pending**: Wait up to 1 hour, then:
```bash
# Check DNS propagation
dig app.octile.eu.cc +short
# Should return GitLab Pages IP
```

**403 Forbidden**: Ensure GitLab project is **Public** (free tier requirement)

**404 Not Found**: Verify `public/index.html` exists in GitLab repo

---

## Summary

**GitLab Pages via GitHub Actions is production-ready** after resolving these key issues:

1. ✅ Assets in `public/` subdirectory
2. ✅ Auto-generated `.gitlab-ci.yml` file
3. ✅ Project access token with `github-actions-deploy` username
4. ✅ Explicit `contents: write` permission
5. ✅ Personal token for GitHub Pages (not `GITHUB_TOKEN`)
6. ✅ Trigger only on `main`, not `gh-pages` or config files
7. ✅ Unified `dist/web/` build output with manifest validation

**Current Status**: Deploying successfully to both GitLab and GitHub Pages on every main branch push affecting `src/**` or `scripts/**`.
