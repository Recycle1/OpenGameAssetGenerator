import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const lock = JSON.parse(
  fs.readFileSync(path.join(root, "package-lock.json"), "utf8"),
);
const fail = (message) => {
  console.error(`Release check failed: ${message}`);
  process.exit(1);
};

if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(pkg.version)) {
  fail(`package.json version "${pkg.version}" is not valid semver`);
}
if (lock.version !== pkg.version || lock.packages?.[""]?.version !== pkg.version) {
  fail("package-lock.json is out of sync; run npm install");
}

const tagFlag = process.argv.indexOf("--tag");
const suppliedTag =
  tagFlag >= 0
    ? process.argv[tagFlag + 1]
    : process.env.GITHUB_REF_TYPE === "tag"
      ? process.env.GITHUB_REF_NAME
      : null;
const expectedTag = `v${pkg.version}`;
if (suppliedTag && suppliedTag !== expectedTag) {
  fail(`tag "${suppliedTag}" does not match package version (${expectedTag})`);
}

const publish = pkg.build?.publish?.[0];
if (
  !publish ||
  publish.provider !== "github" ||
  publish.owner !== "Recycle1" ||
  publish.repo !== "OpenGameAssetGenerator" ||
  publish.releaseType !== "release"
) {
  fail("GitHub release publishing is not configured for stable releases");
}
if (!fs.existsSync(path.join(root, "build", "icon.ico"))) {
  fail("build/icon.ico is missing");
}
if (!fs.existsSync(path.join(root, "dist", "index.html"))) {
  fail("dist/index.html is missing; run npm run build first");
}

console.log(`Release metadata is valid: ${expectedTag}`);
