import { execSync } from 'child_process'
import fs from 'fs'

try {
  const pkgPath = 'package.json'
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'))
  let version = pkg.version

  // Check if a specific version or bump argument was passed (e.g., "patch", "minor", "1.0.66")
  const arg = process.argv[2]?.trim()

  const existingTags = (() => {
    try {
      return execSync('git tag', { encoding: 'utf8' })
        .split('\n')
        .map((t) => t.trim())
        .filter(Boolean)
    } catch {
      return []
    }
  })()

  // Function to bump semver patch
  const bumpPatch = (v) => {
    const parts = v.split('.').map(Number)
    if (parts.length === 3 && parts.every((n) => !isNaN(n))) {
      parts[2] += 1
      return parts.join('.')
    }
    return v
  }

  const bumpMinor = (v) => {
    const parts = v.split('.').map(Number)
    if (parts.length === 3 && parts.every((n) => !isNaN(n))) {
      parts[1] += 1
      parts[2] = 0
      return parts.join('.')
    }
    return v
  }

  // Was the version in package.json manually changed relative to the last tagged release?
  // If so, the user explicitly opted for that version and we must not override it.
  // If not, and the current tag already exists, this is the implicit-release flow,
  // so we bump patch automatically as before.
  let shouldBump = false
  if (arg === 'patch') {
    version = bumpPatch(version)
    shouldBump = true
  } else if (arg === 'minor') {
    version = bumpMinor(version)
    shouldBump = true
  } else if (arg && /^\d+\.\d+\.\d+/.test(arg)) {
    version = arg.replace(/^v/, '')
    shouldBump = true
  } else if (existingTags.includes(`v${version}`)) {
    // Detect manual version bump by inspecting the HEAD commit vs working tree version.
    let headVersion = version
    try {
      const headPkg = JSON.parse(execSync('git show HEAD:package.json', { encoding: 'utf8' }))
      headVersion = headPkg.version
    } catch {
      // Fall back to implicit bump if we cannot resolve HEAD's package.json.
    }

    if (headVersion !== version) {
      console.log(`ℹ️  Manually-set version ${version} detected; keeping it as-is.`)
    } else {
      // No manual bump in place — auto-increment so a new release is generated.
      version = bumpPatch(version)
      shouldBump = true
      console.log(`ℹ️ Tag v${pkg.version} already exists (no manual bump). Auto-incrementing to v${version}...`)
    }
  }

  if (shouldBump) {
    pkg.version = version
    fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n', 'utf8')
    console.log(`📦 Updated package.json version to ${version}`)
  }

  // Always keep src-tauri/tauri.conf.json and src-tauri/Cargo.toml version in sync
  const tauriConfPath = 'src-tauri/tauri.conf.json'
  if (fs.existsSync(tauriConfPath)) {
    const tauriConf = JSON.parse(fs.readFileSync(tauriConfPath, 'utf8'))
    if (tauriConf.version !== version) {
      tauriConf.version = version
      fs.writeFileSync(tauriConfPath, JSON.stringify(tauriConf, null, 2) + '\n', 'utf8')
      console.log(`📦 Synced src-tauri/tauri.conf.json version to ${version}`)
    }
  }
  const tauriCargoPath = 'src-tauri/Cargo.toml'
  if (fs.existsSync(tauriCargoPath)) {
    const cargoContent = fs.readFileSync(tauriCargoPath, 'utf8')
    const updatedCargo = cargoContent.replace(/^version\s*=\s*"[^"]+"/m, `version = "${version}"`)
    if (updatedCargo !== cargoContent) {
      fs.writeFileSync(tauriCargoPath, updatedCargo, 'utf8')
      console.log(`📦 Synced src-tauri/Cargo.toml version to ${version}`)
    }
  }

  const tagName = `v${version}`

  console.log(`\n🚀 Brinsharp Automated Release Pipeline`)
  console.log(`──────────────────────────────────────────`)
  console.log(`Version: ${version}`)
  console.log(`Tag:     ${tagName}\n`)

  // Automatically sync GOOGLE_CLIENT_SECRET from local .env to GitHub Actions Secrets if gh CLI is available
  try {
    if (fs.existsSync('.env')) {
      const envContent = fs.readFileSync('.env', 'utf8')
      const match = envContent.match(/^\s*GOOGLE_CLIENT_SECRET\s*=\s*(.+)\s*$/m)
      if (match && match[1]) {
        const secretVal = match[1].trim().replace(/^['"]|['"]$/g, '')
        if (secretVal) {
          console.log(`🔐 Syncing GOOGLE_CLIENT_SECRET to GitHub Actions Secrets...`)
          execSync('gh secret set GOOGLE_CLIENT_SECRET', {
            input: secretVal,
            stdio: ['pipe', 'inherit', 'inherit']
          })
        }
      }
    }
  } catch {
    console.warn(`⚠️ Could not auto-sync GOOGLE_CLIENT_SECRET via gh CLI. Ensure it is set in GitHub Repo Secrets.`)
  }

  // Stage and commit all uncommitted changes including the version bump
  const status = execSync('git status --porcelain', { encoding: 'utf8' }).trim()
  if (status) {
    console.log(`📝 Staging and committing changes for ${tagName}...`)
    execSync('git add -A', { stdio: 'inherit' })
    execSync(`git commit -m "chore(release): ${tagName}"`, { stdio: 'inherit' })
  }

  console.log(`📤 Pushing branch commits to origin...`)
  try {
    execSync('git push origin HEAD', { stdio: 'inherit' })
  } catch {
    execSync('git push', { stdio: 'inherit' })
  }

  console.log(`📌 Tagging commit as ${tagName}...`)
  execSync(`git tag -f -a ${tagName} -m "Release ${tagName}"`, { stdio: 'inherit' })

  console.log(`📤 Pushing tag ${tagName} to GitHub...`)
  execSync(`git push origin ${tagName} --force`, { stdio: 'inherit' })

  console.log(`\n✅ Release Successfully Triggered!`)
  console.log(`──────────────────────────────────────────`)
  console.log(`🌐 GitHub Actions is now automatically:`)
  console.log(`   1. Running all automated unit & integration tests`)
  console.log(`   2. Compiling Windows (.exe), macOS (.dmg), & Linux (.AppImage)`)
  console.log(`   3. Publishing the final release live to GitHub (No manual steps needed!)\n`)
} catch (err) {
  console.error('\n❌ Release trigger failed:', err.message)
  process.exit(1)
}
