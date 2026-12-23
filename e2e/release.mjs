// Puts the signed app and update.json, which installed apps look for, in a GitHub release.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'

const code = +process.env.APP_BUILD
const name = `0.${code}`
const repo = process.env.GITHUB_REPOSITORY
const out = new URL('./out/release/', import.meta.url).pathname
mkdirSync(out, { recursive: true })
copyFileSync(new URL('../android/app/build/outputs/apk/debug/app-debug.apk', import.meta.url).pathname, `${out}page-jumper.apk`)
const sha256 = createHash('sha256').update(readFileSync(`${out}page-jumper.apk`)).digest('hex')
const apk = `https://github.com/${repo}/releases/download/v${name}/page-jumper.apk`
writeFileSync(`${out}update.json`, JSON.stringify({ code, name, apk, sha256 }))
execFileSync('gh', ['release', 'create', `v${name}`, `${out}page-jumper.apk`, `${out}update.json`, '--repo', repo, '--target', process.env.GITHUB_SHA, '--latest', '--title', `Page Jumper ${name}`, '--notes', 'Trial version for Android. Installed apps from 0.3 on find it by themselves.'], { stdio: 'inherit' })
